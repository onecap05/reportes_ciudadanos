using System.Buffers;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Net.Http.Headers;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Api.Reports;

internal sealed class MultipartEvidence(EvidenceLimits limits, EvidenceImageReader images, EvidenceVideoReader videos,
    ILogger<MultipartEvidence> logger) : IDisposable
{
    // Two transcodes at a time bound the application's temporary disk use and CPU pressure.
    private readonly SemaphoreSlim slots = new(2, 2);

    public async Task<IResult> ProcessAsync(HttpRequest request, Func<EvidenceMedia, CancellationToken, Task<IResult>> handle,
        CancellationToken ct)
    {
        if (!MediaTypeHeaderValue.TryParse(request.ContentType, out var mediaType) ||
            !string.Equals(mediaType.MediaType.Value, "multipart/form-data", StringComparison.OrdinalIgnoreCase))
            return Results.Problem(statusCode: 415, title: "Envía una evidencia como multipart/form-data.");

        var boundary = HeaderUtilities.RemoveQuotes(mediaType.Boundary).Value;
        if (string.IsNullOrEmpty(boundary) || boundary.Length > 128) return Invalid("El formulario multipart no es válido.");

        var maxBody = Math.Max(limits.MaxBytes, limits.MaxVideoBytes) + 64L * 1024;
        if (request.ContentLength > maxBody) return TooLarge();
        if (request.HttpContext.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } max)
            max.MaxRequestBodySize = maxBody;

        if (!await slots.WaitAsync(0, ct))
            return Results.Problem(statusCode: 503, title: "Hay otras evidencias en proceso. Intenta de nuevo.");
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromMinutes(10));
        var token = deadline.Token;
        DirectoryInfo? workspace = null;
        try
        {
            var reader = new MultipartReader(boundary, request.Body);
            var section = await reader.ReadNextSectionAsync(token);
            if (section is null || !ContentDispositionHeaderValue.TryParse(section.ContentDisposition, out var disposition) ||
                !string.Equals(disposition.DispositionType.Value, "form-data", StringComparison.OrdinalIgnoreCase) ||
                HeaderUtilities.RemoveQuotes(disposition.Name).Value != "file" ||
                (!disposition.FileName.HasValue && !disposition.FileNameStar.HasValue))
                return Invalid("Envía un archivo en el campo file.");

            var fileName = HeaderUtilities.RemoveQuotes(disposition.FileNameStar.HasValue ? disposition.FileNameStar : disposition.FileName).Value ?? "";
            var header = new byte[VideoHeader.ProbeBytes];
            var count = await section.Body.ReadAtLeastAsync(header, header.Length, false, token);
            if (count == 0) return Invalid("La evidencia está vacía.");
            var container = VideoHeader.Read(header.AsSpan(0, count));
            var limit = container.HasValue ? limits.MaxVideoBytes : limits.MaxBytes;
            if (count > limit) return TooLarge();

            workspace = Directory.CreateTempSubdirectory("urbango-evidence-");
            var source = Path.Combine(workspace.FullName, "upload.media");
            await using (var target = File.Open(source, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                await target.WriteAsync(header.AsMemory(0, count), token);
                if (!await CopyWithinAsync(section.Body, target, limit - count, token)) return TooLarge();
            }
            if (await reader.ReadNextSectionAsync(token) is not null)
                return Invalid("Envía una sola evidencia en cada solicitud.");

            if (container is null)
            {
                await using var input = File.OpenRead(source);
                var image = await images.ReadAsync(input, fileName, token);
                if (image is null) return Invalid("Se requiere un JPEG, PNG, WebP, MP4, WebM o MOV compatible.");
                await using var bytes = new MemoryStream(image.Content, writable: false);
                return await handle(new(image.OriginalName, image.MimeType, EvidenceKind.Image, bytes, image.Content.Length), token);
            }

            var output = Path.Combine(workspace.FullName, "normalized.media");
            if (!await videos.NormalizeAsync(source, output, container.Value, limit, token))
                return Invalid("El video no es reproducible, está dañado o supera los límites de duración o resolución.");
            await using var content = File.OpenRead(output);
            if (content.Length >= limit) return TooLarge();
            if (content.Length == 0) return Invalid("El video está vacío.");
            await using var original = File.OpenRead(source);
            var hash = Convert.ToHexString(await SHA256.HashDataAsync(original, token));
            var mime = container == VideoContainer.WebM ? "video/webm" : "video/mp4";
            var name = EvidenceImageReader.SafeName(fileName, container == VideoContainer.WebM ? "video.webm" : "video.mp4");
            return await handle(new(name, mime, EvidenceKind.Video, content, (int)content.Length, hash), token);
        }
        catch (BadHttpRequestException error) when (error.StatusCode == 413) { return TooLarge(); }
        catch (InvalidDataException) { return Invalid("El formulario multipart no es válido."); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return Results.Problem(statusCode: 408, title: "Se agotó el tiempo para recibir y guardar la evidencia.");
        }
        catch (EvidenceProcessorUnavailable)
        {
            return Results.Problem(statusCode: 503, title: "El procesamiento de video no está disponible.");
        }
        finally
        {
            if (workspace is not null)
            {
                try
                {
                    File.Delete(Path.Combine(workspace.FullName, "upload.media"));
                    File.Delete(Path.Combine(workspace.FullName, "normalized.media"));
                    workspace.Delete();
                }
                catch (IOException) { logger.LogWarning("Unable to remove a temporary evidence workspace."); }
                catch (UnauthorizedAccessException) { logger.LogWarning("Unable to remove a temporary evidence workspace."); }
            }
            slots.Release();
        }
    }

    private static async Task<bool> CopyWithinAsync(Stream source, Stream target, int remaining, CancellationToken ct)
    {
        var buffer = ArrayPool<byte>.Shared.Rent(64 * 1024);
        try
        {
            int read;
            while ((read = await source.ReadAsync(buffer.AsMemory(0, Math.Min(buffer.Length, remaining + 1)), ct)) != 0)
            {
                if (read > remaining) return false;
                await target.WriteAsync(buffer.AsMemory(0, read), ct);
                remaining -= read;
            }
            return true;
        }
        finally { ArrayPool<byte>.Shared.Return(buffer); }
    }

    private static IResult Invalid(string message) => Results.ValidationProblem(new Dictionary<string, string[]> { ["file"] = [message] });
    private static IResult TooLarge() => Results.Problem(statusCode: 413, title: "La evidencia supera el tamaño permitido para su formato.");
    public void Dispose() => slots.Dispose();
}
