using SkiaSharp;
using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Api.Reports;

internal sealed class EvidenceImageReader(EvidenceLimits limits)
{
    public async Task<EvidenceImage?> ReadAsync(IFormFile file, CancellationToken cancellationToken)
    {
        await using var source = file.OpenReadStream();
        using var buffer = new MemoryStream();
        await source.CopyToAsync(buffer, cancellationToken);
        buffer.Position = 0;

        using var codec = SKCodec.Create(buffer);
        if (codec is null) return null;
        var format = codec.EncodedFormat;
        var (mime, extension) = format switch
        {
            SKEncodedImageFormat.Jpeg => ("image/jpeg", "jpg"),
            SKEncodedImageFormat.Png => ("image/png", "png"),
            SKEncodedImageFormat.Webp => ("image/webp", "webp"),
            _ => (null, null)
        };
        if (mime is null) return null;

        var info = codec.Info;
        if (info.Width <= 0 || info.Height <= 0 || (long)info.Width * info.Height > 16_000_000)
            return null;

        cancellationToken.ThrowIfCancellationRequested();
        using var bitmap = new SKBitmap(new SKImageInfo(info.Width, info.Height));
        if (codec.GetPixels(bitmap.Info, bitmap.GetPixels()) != SKCodecResult.Success)
            return null;
        using var encoded = bitmap.Encode(format, 90);
        if (encoded is null || encoded.Size > limits.MaxBytes) return null;
        cancellationToken.ThrowIfCancellationRequested();

        return new(SafeName(file.FileName, extension!), mime, encoded.ToArray());
    }

    private static string SafeName(string suppliedName, string extension)
    {
        var leaf = suppliedName.Replace('\\', '/').Split('/')[^1];
        var name = string.Concat(leaf.Where(c => !char.IsControl(c) && c is not ('"' or ':' or '<' or '>' or '|' or '*' or '?')))
            .Trim().Trim('.');
        if (name.Length == 0) return $"foto.{extension}";
        return name.Length <= 180 ? name : name[..180].TrimEnd();
    }
}
