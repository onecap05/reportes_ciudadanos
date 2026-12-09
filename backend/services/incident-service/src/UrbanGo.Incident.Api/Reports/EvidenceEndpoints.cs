using System.Text.Json;
using Microsoft.Net.Http.Headers;
using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Api.Reports;

internal static class EvidenceEndpoints
{
    private sealed record PublicationInput(bool? PubliclyVisible);

    public static void MapEvidence(this RouteGroupBuilder reports)
    {
        var evidence = reports.MapGroup("/{id:guid}/evidence");
        evidence.MapPost("", UploadAsync);
        evidence.MapGet("", ListAsync);
        evidence.MapMethods("/{evidenceId:guid}", ["GET", "HEAD"], DownloadAsync);
        evidence.MapPut("/{evidenceId:guid}/publication", SetPublicationAsync);
        evidence.MapPost("/{evidenceId:guid}/playback", AuthorizePlaybackAsync);
    }

    private static async Task<IResult> SetPublicationAsync(Guid id, Guid evidenceId, HttpRequest request,
        HttpContext context, IReportEvidenceAccess evidence, CancellationToken cancellationToken)
    {
        if (!request.HasJsonContentType())
            return Results.Problem(statusCode: StatusCodes.Status415UnsupportedMediaType,
                title: "Envía el consentimiento como application/json.");
        PublicationInput? input;
        try { input = await request.ReadFromJsonAsync<PublicationInput>(cancellationToken); }
        catch (JsonException) { return InvalidPublication(); }
        catch (BadHttpRequestException error) when (error.StatusCode == 400) { return InvalidPublication(); }
        if (input?.PubliclyVisible is not bool publiclyVisible) return InvalidPublication();

        var outcome = await evidence.SetPubliclyVisibleAsync(ReportEndpoints.CitizenId(context), id, evidenceId,
            publiclyVisible, cancellationToken);
        return outcome switch
        {
            EvidencePublicationOutcome.Updated => Results.Ok(new { publiclyVisible }),
            EvidencePublicationOutcome.NotFound => NotFound(),
            EvidencePublicationOutcome.UnsupportedKind => Results.Problem(statusCode: StatusCodes.Status409Conflict,
                title: "Solo se pueden autorizar fotografías para publicación."),
            _ => throw new InvalidOperationException("Resultado de publicación de evidencia desconocido.")
        };
    }

    private static async Task<IResult> AuthorizePlaybackAsync(Guid id, Guid evidenceId, HttpContext context,
        IReportEvidenceAccess evidence, EvidencePlaybackGrant grant, IWebHostEnvironment environment, CancellationToken ct)
    {
        if (!EvidencePlaybackGrant.SameOrigin(context.Request)) return Results.StatusCode(StatusCodes.Status403Forbidden);
        var item = await evidence.DownloadAsync(ReportEndpoints.CitizenId(context), id, evidenceId, ct);
        if (item?.Metadata.Kind != "video") return NotFound();
        grant.Issue(context, id, evidenceId, environment.IsDevelopment());
        return Results.NoContent();
    }

    public static void MapEvidencePlayback(this WebApplication app)
    {
        app.MapMethods("/reports/{id:guid}/evidence/{evidenceId:guid}/playback", ["GET", "HEAD"], DownloadAsync)
            .AddEndpointFilter(async (call, next) =>
            {
                var http = call.HttpContext;
                http.Response.Headers.CacheControl = "no-store";
                http.Response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
                if (!EvidencePlaybackGrant.SameOrigin(http.Request))
                    return Results.StatusCode(StatusCodes.Status403Forbidden);
                if (!Guid.TryParse(http.Request.RouteValues["id"]?.ToString(), out var report)
                    || !Guid.TryParse(http.Request.RouteValues["evidenceId"]?.ToString(), out var evidence))
                    return NotFound();
                var grant = http.RequestServices.GetRequiredService<EvidencePlaybackGrant>();
                var authorization = grant.Read(report, evidence, http.Request.Cookies[EvidencePlaybackGrant.Cookie]);
                if (authorization is null) return Results.Unauthorized();
                http.Request.Headers.Authorization = authorization;
                return await next(call);
            })
            .AddEndpointFilter<VerifiedCitizenFilter>();
    }

    private static async Task<IResult> UploadAsync(Guid id, HttpContext context, IReportEvidenceAccess evidence,
        MultipartEvidence multipart, CancellationToken cancellationToken)
    {
        var citizenId = ReportEndpoints.CitizenId(context);
        if (!await evidence.OwnsReportAsync(citizenId, id, cancellationToken)) return NotFound();

        return await multipart.ProcessAsync(context.Request, async (media, token) =>
        {
            var response = await evidence.UploadAsync(citizenId, id, media, token);
            return response.Outcome switch
            {
                EvidenceUploadOutcome.Created => Results.Created($"/api/incidents/reports/{id:D}/evidence/{response.Metadata!.Id:D}", response.Metadata),
                EvidenceUploadOutcome.Existing => Results.Ok(response.Metadata),
                EvidenceUploadOutcome.NotFound => NotFound(),
                EvidenceUploadOutcome.LimitReached => Results.Problem(statusCode: 409, title: "El reporte alcanzó su límite de evidencias de este tipo."),
                _ => Unavailable()
            };
        }, cancellationToken);
    }

    private static async Task<IResult> ListAsync(Guid id, HttpContext context, IReportEvidenceAccess evidence,
        CancellationToken cancellationToken)
    {
        var rows = await evidence.ListAsync(ReportEndpoints.CitizenId(context), id, cancellationToken);
        return rows is null ? NotFound() : Results.Ok(new { items = rows });
    }

    private static Task<IResult> DownloadAsync(Guid id, Guid evidenceId, HttpContext context,
        IReportEvidenceAccess evidence, CancellationToken cancellationToken)
        => DownloadResultAsync(context, () => evidence.DownloadAsync(ReportEndpoints.CitizenId(context), id, evidenceId,
            cancellationToken));

    internal static async Task<IResult> DownloadResultAsync(HttpContext context, Func<Task<EvidenceDownload?>> download)
    {
        var result = await download();
        if (result is null) return NotFound();

        var metadata = result.Metadata;
        var request = context.Request;
        var response = context.Response;
        var video = metadata.Kind == "video";
        var head = HttpMethods.IsHead(request.Method);
        var etag = $"\"{metadata.Id:N}\"";
        EvidenceRange? range = null;
        if (video && !head && request.Headers.TryGetValue(HeaderNames.Range, out var requested) &&
            (!request.Headers.TryGetValue(HeaderNames.IfRange, out var validator) || validator.ToString() == etag))
        {
            range = ParseRange(requested.ToString(), metadata.Size);
            if (range is null)
            {
                response.Headers.AcceptRanges = "bytes";
                response.Headers.ContentRange = FormattableString.Invariant($"bytes */{metadata.Size}");
                return Results.StatusCode(StatusCodes.Status416RangeNotSatisfiable);
            }
        }

        EvidenceContent? content = null;
        try
        {
            if (!head) content = await result.OpenAsync(range, context.RequestAborted);
        }
        catch (EvidenceStorageException) { return Unavailable(); }

        using (content)
        {
            response.Headers.XContentTypeOptions = "nosniff";
            response.Headers.CacheControl = "no-store";
            response.Headers.ContentSecurityPolicy = "default-src 'none'; sandbox";
            if (video)
            {
                response.Headers.AcceptRanges = "bytes";
                response.Headers.ETag = etag;
            }

            var extension = metadata.MimeType switch
            {
                "image/jpeg" => ".jpg", "image/png" => ".png", "image/webp" => ".webp",
                "video/mp4" => ".mp4", "video/webm" => ".webm", _ => ".bin"
            };
            var disposition = new ContentDispositionHeaderValue(video && !request.Query.ContainsKey("download") ? "inline" : "attachment");
            disposition.SetHttpFileName(Path.GetFileNameWithoutExtension(metadata.OriginalName) + extension);
            response.Headers.ContentDisposition = disposition.ToString();
            response.ContentType = metadata.MimeType;
            response.ContentLength = range?.Length ?? metadata.Size;
            if (range is { } part)
            {
                response.StatusCode = StatusCodes.Status206PartialContent;
                response.Headers.ContentRange = FormattableString.Invariant($"bytes {part.Start}-{part.End}/{metadata.Size}");
            }

            if (content is not null)
            {
                try { await content.Stream.CopyToAsync(response.Body, context.RequestAborted); }
                catch (IOException) { context.Abort(); }
            }
        }
        return Results.Empty;
    }

    internal static EvidenceRange? ParseRange(string header, long size)
    {
        if (!RangeHeaderValue.TryParse(header, out var parsed) ||
            !string.Equals(parsed.Unit.Value, "bytes", StringComparison.OrdinalIgnoreCase) ||
            parsed.Ranges.Count != 1 || size <= 0)
            return null;
        var requested = parsed.Ranges.Single();
        if (requested.From is long start)
        {
            if (start >= size) return null;
            var end = Math.Min(size - 1, requested.To ?? size - 1);
            return end < start ? null : new(start, end);
        }
        return requested.To is > 0 ? new(Math.Max(0, size - requested.To.Value), size - 1) : null;
    }

    private static IResult NotFound() => Results.Problem(statusCode: 404, title: "Reporte o evidencia no encontrados.");
    private static IResult Unavailable() => Results.Problem(statusCode: 503, title: "El almacenamiento de evidencias no está disponible.");

    private static IResult InvalidPublication() => Results.ValidationProblem(new Dictionary<string, string[]>
    {
        ["publiclyVisible"] = ["Envía un booleano que indique si autorizas la publicación de la fotografía."]
    });
}
