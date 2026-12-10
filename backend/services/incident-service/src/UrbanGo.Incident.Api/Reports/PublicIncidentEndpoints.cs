using UrbanGo.Incident.Application.Reports;
using Microsoft.Net.Http.Headers;
using Microsoft.AspNetCore.Mvc;

namespace UrbanGo.Incident.Api.Reports;

internal static class PublicIncidentEndpoints
{
    private const int MaximumIds = 100;

    public static void MapPublicIncidents(this WebApplication app)
    {
        var incidents = app.MapGroup("/public/incidents");
        incidents.MapGet("", MapDetailsAsync);
        incidents.MapGet("/{id:guid}", DetailAsync);
        incidents.MapGet("/{id:guid}/evidence", PublicEvidenceAsync);
        incidents.MapMethods("/{id:guid}/evidence/{evidenceId:guid}", ["GET", "HEAD"], PublicMediaAsync);
    }

    private static async Task<IResult> MapDetailsAsync(HttpRequest request, IReportRepository reports,
        CancellationToken cancellationToken)
    {
        request.HttpContext.Response.Headers.CacheControl = "no-store";
        if (!request.Query.TryGetValue("ids", out var values) || values.Count != 1)
            return InvalidIds();

        var rawIds = values[0]!.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (rawIds.Length is 0 or > MaximumIds)
            return InvalidIds();
        var ids = new HashSet<Guid>();
        foreach (var raw in rawIds)
        {
            if (!Guid.TryParse(raw, out var id) || id == Guid.Empty)
                return InvalidIds();
            ids.Add(id);
        }

        return Results.Ok(await reports.PublicDetailsAsync(ids.ToArray(), cancellationToken));
    }

    private static async Task<IResult> DetailAsync(Guid id, HttpRequest request, IReportRepository reports,
        CancellationToken cancellationToken)
    {
        request.HttpContext.Response.Headers.CacheControl = "no-store";
        var result = await reports.PublicDetailsAsync([id], cancellationToken);
        return result.Count == 0 ? Results.NotFound() : Results.Ok(result[0]);
    }

    private static async Task<IResult> PublicEvidenceAsync(Guid id, HttpRequest request, IReportEvidenceAccess evidence,
        CancellationToken cancellationToken)
    {
        request.HttpContext.Response.Headers.CacheControl = "no-store";
        return Results.Ok(await evidence.ListPublicAsync(id, cancellationToken));
    }

    internal static async Task<IResult> PublicMediaAsync(Guid id, Guid evidenceId, HttpContext context,
        IReportEvidenceAccess evidence, EvidenceImageReader images, EvidenceLimits limits,
        [FromServices] ILogger<Program> logger, CancellationToken cancellationToken)
    {
        var response = context.Response;
        response.Headers.CacheControl = "no-store";
        response.Headers.XContentTypeOptions = "nosniff";
        response.Headers.ContentSecurityPolicy = "default-src 'none'; sandbox";
        var download = await evidence.DownloadPublicAsync(id, evidenceId, cancellationToken);
        if (download is null)
            return Results.NotFound();
        if (download.Metadata is { Kind: "video", MimeType: "video/mp4" or "video/webm" } video &&
            video.Size <= limits.MaxVideoBytes)
            return await EvidenceEndpoints.DownloadResultAsync(context, () => Task.FromResult<EvidenceDownload?>(download),
                $"video-{evidenceId:N}");
        if (download.Metadata.Kind != "image" || download.Metadata.Size > limits.MaxBytes)
            return Results.NotFound();

        try
        {
            using var content = await download.OpenAsync(null, cancellationToken);
            var image = await images.ReadAsync(content.Stream, "foto-publica", cancellationToken);
            if (image is null)
            {
                logger.LogWarning("La fotografía pública {EvidenceId} del incidente {IncidentId} no pudo normalizarse.",
                    evidenceId, id);
                return Results.Problem(statusCode: StatusCodes.Status422UnprocessableEntity,
                    title: "La fotografía autorizada no se puede procesar para consulta pública.");
            }

            var extension = image.MimeType switch
            {
                "image/jpeg" => "jpg",
                "image/png" => "png",
                "image/webp" => "webp",
                _ => throw new InvalidOperationException("El procesador devolvió un formato de imagen no admitido.")
            };
            var disposition = new ContentDispositionHeaderValue("inline");
            disposition.SetHttpFileName($"foto-{evidenceId:N}.{extension}");
            response.Headers.ContentDisposition = disposition.ToString();
            return Results.Bytes(image.Content, image.MimeType);
        }
        catch (EvidenceStorageException)
        {
            return Results.Problem(statusCode: StatusCodes.Status503ServiceUnavailable,
                title: "El almacenamiento de evidencias no está disponible.");
        }
    }

    private static IResult InvalidIds() => Results.ValidationProblem(new Dictionary<string, string[]>
    {
        ["ids"] = [$"Envía entre 1 y {MaximumIds} UUID de incidente válidos."]
    });
}
