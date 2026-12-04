using Microsoft.AspNetCore.Http.Features;
using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Api.Reports;

internal static class EvidenceEndpoints
{
    public static void MapEvidence(this RouteGroupBuilder reports)
    {
        var evidence = reports.MapGroup("/{id:guid}/evidence");
        evidence.MapPost("", UploadAsync);
        evidence.MapGet("", ListAsync);
        evidence.MapGet("/{evidenceId:guid}", DownloadAsync);
    }

    private static async Task<IResult> UploadAsync(Guid id, HttpContext context, IReportEvidenceAccess evidence,
        EvidenceImageReader images, EvidenceLimits limits, CancellationToken cancellationToken)
    {
        var citizenId = ReportEndpoints.CitizenId(context);
        if (!await evidence.OwnsReportAsync(citizenId, id, cancellationToken)) return NotFound();
        var request = context.Request;
        if (request.ContentType?.StartsWith("multipart/form-data", StringComparison.OrdinalIgnoreCase) != true)
            return Results.Problem(statusCode: 415, title: "Envía una foto como multipart/form-data.");

        var maxBody = limits.MaxBytes + 64L * 1024;
        if (request.ContentLength > maxBody) return TooLarge();
        if (context.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } size)
            size.MaxRequestBodySize = maxBody;

        IFormCollection form;
        try { form = await request.ReadFormAsync(cancellationToken); }
        catch (BadHttpRequestException error) when (error.StatusCode == 413) { return TooLarge(); }
        catch (InvalidDataException) { return InvalidFile("El formulario multipart no es válido."); }

        if (form.Files.Count != 1 || form.Files[0].Name != "file" || form.Files[0].Length == 0)
            return InvalidFile("Envía una foto no vacía en el campo file.");
        var file = form.Files[0];
        if (file.Length > limits.MaxBytes) return TooLarge();
        var image = await images.ReadAsync(file, cancellationToken);
        if (image is null)
            return InvalidFile("Se requiere una imagen JPEG, PNG o WebP válida dentro de los límites de tamaño y resolución.");

        var response = await evidence.UploadAsync(citizenId, id, image, cancellationToken);
        return response.Outcome switch
        {
            EvidenceUploadOutcome.Created => Results.Created($"/api/incidents/reports/{id:D}/evidence/{response.Metadata!.Id:D}", response.Metadata),
            EvidenceUploadOutcome.Existing => Results.Ok(response.Metadata),
            EvidenceUploadOutcome.NotFound => NotFound(),
            EvidenceUploadOutcome.LimitReached => Results.Problem(statusCode: 409, title: "El reporte alcanzó su límite de evidencias."),
            _ => Unavailable()
        };
    }

    private static async Task<IResult> ListAsync(Guid id, HttpContext context, IReportEvidenceAccess evidence,
        CancellationToken cancellationToken)
    {
        var rows = await evidence.ListAsync(ReportEndpoints.CitizenId(context), id, cancellationToken);
        return rows is null ? NotFound() : Results.Ok(new { items = rows });
    }

    private static async Task<IResult> DownloadAsync(Guid id, Guid evidenceId, HttpContext context,
        IReportEvidenceAccess evidence, CancellationToken cancellationToken)
        => await DownloadResultAsync(context, () => evidence.DownloadAsync(ReportEndpoints.CitizenId(context), id, evidenceId,
            cancellationToken));

    internal static async Task<IResult> DownloadResultAsync(HttpContext context, Func<Task<EvidenceDownload?>> download)
    {
        try
        {
            var result = await download();
            if (result is null) return NotFound();
            context.Response.Headers.XContentTypeOptions = "nosniff";
            var extension = result.Metadata.MimeType switch { "image/jpeg" => ".jpg", "image/png" => ".png", _ => ".webp" };
            return Results.File(result.Content, result.Metadata.MimeType,
                Path.GetFileNameWithoutExtension(result.Metadata.OriginalName) + extension);
        }
        catch (EvidenceStorageException) { return Unavailable(); }
    }

    private static IResult InvalidFile(string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { ["file"] = [message] });
    private static IResult TooLarge() => Results.Problem(statusCode: 413, title: "La foto supera el tamaño permitido.");
    private static IResult NotFound() => Results.Problem(statusCode: 404, title: "Reporte o evidencia no encontrados.");
    private static IResult Unavailable() => Results.Problem(statusCode: 503, title: "El almacenamiento de evidencias no está disponible.");
}
