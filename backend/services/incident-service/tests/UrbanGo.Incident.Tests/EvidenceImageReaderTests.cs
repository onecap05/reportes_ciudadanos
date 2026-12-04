using Microsoft.AspNetCore.Http;
using SkiaSharp;
using UrbanGo.Incident.Api.Reports;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class EvidenceImageReaderTests
{
    [Theory]
    [InlineData(SKEncodedImageFormat.Jpeg, "image/jpeg")]
    [InlineData(SKEncodedImageFormat.Png, "image/png")]
    [InlineData(SKEncodedImageFormat.Webp, "image/webp")]
    public async Task Reads_the_actual_image_type_and_removes_a_trailing_payload(SKEncodedImageFormat format, string mime)
    {
        using var bitmap = new SKBitmap(new SKImageInfo(3, 2));
        bitmap.Erase(SKColors.Red);
        using var data = bitmap.Encode(format, 90);
        byte[] tail = [0x01, 0x02, 0x03, 0x04, 0x95, 0x96, 0x97, 0x98];
        using var upload = new MemoryStream([.. data.ToArray(), .. tail]);
        var file = new FormFile(upload, 0, upload.Length, "file", "../photos/test.exe");

        var result = await new EvidenceImageReader(new()).ReadAsync(file, CancellationToken.None);

        Assert.NotNull(result);
        Assert.Equal(mime, result.MimeType);
        Assert.Equal("test.exe", result.OriginalName);
        Assert.False(result.Content.AsSpan().EndsWith(tail));
        using var decoded = SKBitmap.Decode(result.Content);
        Assert.Equal(3, decoded.Width);
        Assert.Equal(2, decoded.Height);
    }

    [Fact]
    public async Task Rejects_a_truncated_image()
    {
        using var bitmap = new SKBitmap(new SKImageInfo(8, 8));
        using var data = bitmap.Encode(SKEncodedImageFormat.Png, 90);
        using var upload = new MemoryStream(data.ToArray()[..33]);
        var file = new FormFile(upload, 0, upload.Length, "file", "test.png");

        Assert.Null(await new EvidenceImageReader(new()).ReadAsync(file, CancellationToken.None));
    }
}
