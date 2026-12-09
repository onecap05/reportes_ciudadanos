using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace UrbanGo.Incident.Api.Reports;

internal sealed class EvidenceProcessorUnavailable : Exception;

internal sealed class EvidenceVideoReader(IConfiguration configuration)
{
    private const int MaxPixels = 4096 * 2160;
    private const int OutputTextLimit = 64 * 1024;
    private readonly string ffmpeg = configuration["Evidence:FfmpegPath"] ?? "ffmpeg";
    private readonly string ffprobe = configuration["Evidence:FfprobePath"] ?? "ffprobe";

    public async Task<bool> NormalizeAsync(string source, string output, VideoContainer container, int maxBytes,
        CancellationToken cancellationToken)
    {
        var webm = container == VideoContainer.WebM;
        var input = new List<string>
        {
            "-protocol_whitelist", "file", "-f", webm ? "matroska" : "mov",
            "-probesize", "8000000", "-analyzeduration", "5000000"
        };
        if (!webm) input.AddRange(["-enable_drefs", "0", "-use_absolute_path", "0"]);

        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromMinutes(3));
        try
        {
            var probe = await RunAsync(ffprobe, ["-v", "error", "-max_alloc", "67108864", .. input,
                "-show_entries", "format=duration:stream=codec_type,width,height,index:stream_disposition=attached_pic",
                "-of", "json", source], Path.GetDirectoryName(source)!, deadline.Token);
            if (probe is null) return false;
            var description = JsonSerializer.Deserialize<ProbeResult>(probe);
            if (double.TryParse(description?.Format?.Duration, NumberStyles.Float, CultureInfo.InvariantCulture, out var duration) &&
                (!double.IsFinite(duration) || duration is <= 0 or > 300))
                return false;

            var video = description!.Streams?.FirstOrDefault(stream => stream.CodecType == "video" && stream.Disposition?.AttachedPicture != 1);
            if (video is null || video.Width is < 2 or > 4096 || video.Height is < 2 or > 4096 ||
                (long)video.Width * video.Height > MaxPixels)
                return false;

            List<string> encode =
            [
                "-nostdin", "-loglevel", "error", "-xerror", "-max_alloc", "67108864",
                "-filter_threads", "1", .. input, "-threads", "2", "-max_pixels", MaxPixels.ToString(CultureInfo.InvariantCulture),
                "-err_detect", "explode", "-i", source,
                "-map", FormattableString.Invariant($"0:{video.Index}"), "-map", "0:a:0?",
                "-map_metadata", "-1", "-map_chapters", "-1", "-sn", "-dn",
                "-vf", "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
                "-pix_fmt", "yuv420p", "-threads", "2", "-ac", "2", "-ar", "48000", "-t", "301",
                "-fs", maxBytes.ToString(CultureInfo.InvariantCulture), "-progress", "pipe:1", "-nostats"
            ];
            if (webm)
                encode.AddRange(["-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "6", "-crf", "14",
                    "-b:v", "2M", "-c:a", "libopus", "-f", "webm"]);
            else
                encode.AddRange(["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac",
                    "-movflags", "+faststart", "-f", "mp4"]);
            encode.Add(output);

            var result = await RunAsync(ffmpeg, encode, Path.GetDirectoryName(source)!, deadline.Token);
            if (result is null) return false;
            var progress = result.Split('\n');
            return progress.Any(FrameWasDecoded) && progress.Any(line => line.TrimEnd() == "progress=end") &&
                !progress.Any(ExceededDuration);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new EvidenceProcessorUnavailable();
        }
        catch (JsonException) { return false; }
    }

    private static bool FrameWasDecoded(string line) => line.StartsWith("frame=", StringComparison.Ordinal) &&
        long.TryParse(line.AsSpan("frame=".Length), NumberStyles.Integer, CultureInfo.InvariantCulture, out var frames) && frames > 0;

    private static bool ExceededDuration(string line) => line.StartsWith("out_time_us=", StringComparison.Ordinal) &&
        long.TryParse(line.AsSpan("out_time_us=".Length), NumberStyles.Integer, CultureInfo.InvariantCulture, out var time) &&
        time > 300_000_000;

    private static async Task<string?> RunAsync(string executable, IEnumerable<string> arguments, string workspace,
        CancellationToken ct)
    {
        var start = new ProcessStartInfo(executable)
        {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true,
            WorkingDirectory = workspace
        };
        // The media process only needs a binary search path and its private working directory.
        start.Environment.Clear();
        start.Environment["PATH"] = Environment.GetEnvironmentVariable("PATH") ?? "";
        if (OperatingSystem.IsWindows())
            start.Environment["SystemRoot"] = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        foreach (var argument in arguments) start.ArgumentList.Add(argument);
        Process process;
        try { process = Process.Start(start) ?? throw new EvidenceProcessorUnavailable(); }
        catch (Win32Exception) { throw new EvidenceProcessorUnavailable(); }

        using (process)
        {
            var stdout = DrainAsync(process.StandardOutput, capture: true);
            var stderr = DrainAsync(process.StandardError, capture: false);
            try { await process.WaitForExitAsync(ct); }
            catch (OperationCanceledException)
            {
                try { process.Kill(entireProcessTree: true); }
                catch (InvalidOperationException) when (process.HasExited) { }
                await process.WaitForExitAsync();
                throw;
            }
            finally { await Task.WhenAll(stdout, stderr); }
            return process.ExitCode == 0 ? await stdout : null;
        }
    }

    private static async Task<string> DrainAsync(StreamReader reader, bool capture)
    {
        var result = new StringBuilder();
        var buffer = new char[4096];
        int read;
        while ((read = await reader.ReadAsync(buffer.AsMemory())) != 0)
        {
            if (capture && result.Length < OutputTextLimit)
                result.Append(buffer, 0, Math.Min(read, OutputTextLimit - result.Length));
        }
        // The last progress block contains the frame count. Ordinary output stays far below this cap.
        return result.ToString();
    }

    private sealed record ProbeResult([property: JsonPropertyName("format")] ProbeFormat? Format,
        [property: JsonPropertyName("streams")] ProbeStream[]? Streams);
    private sealed record ProbeFormat([property: JsonPropertyName("duration")] string? Duration);
    private sealed record ProbeStream([property: JsonPropertyName("codec_type")] string? CodecType,
        [property: JsonPropertyName("index")] int Index, [property: JsonPropertyName("width")] int Width,
        [property: JsonPropertyName("height")] int Height, [property: JsonPropertyName("disposition")] ProbeDisposition? Disposition);
    private sealed record ProbeDisposition([property: JsonPropertyName("attached_pic")] int AttachedPicture);
}
