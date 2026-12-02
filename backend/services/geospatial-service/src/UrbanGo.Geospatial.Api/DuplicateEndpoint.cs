using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http.Features;
using UrbanGo.Geospatial.Application.Incidents;
using UrbanGo.Geospatial.Domain.Incidents;
using UrbanGo.Geospatial.Domain.Locations;

namespace UrbanGo.Geospatial.Api;

internal static class DuplicateEndpoint
{
    public static async Task<IResult> SearchAsync(HttpContext context, InternalServiceCredential credential,
        DuplicateSearch search, CancellationToken cancellationToken)
    {
        context.Response.Headers.CacheControl = "no-store";
        if (!credential.Allows(context.Request.Headers))
            return Results.Problem(statusCode: StatusCodes.Status401Unauthorized, title: "Se requiere autenticación interna.");

        var request = context.Request;
        var maxBody = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (maxBody is { IsReadOnly: false })
            maxBody.MaxRequestBodySize = 4096;
        if (!request.HasJsonContentType())
            return InvalidBody();

        DuplicateRequest? body;
        try
        {
            body = await request.ReadFromJsonAsync<DuplicateRequest>(cancellationToken);
        }
        catch (BadHttpRequestException exception)
        {
            return exception.StatusCode == StatusCodes.Status413PayloadTooLarge
                ? Results.Problem(statusCode: exception.StatusCode, title: "La solicitud interna es demasiado grande.")
                : InvalidBody();
        }
        catch (JsonException)
        {
            return InvalidBody();
        }
        catch (InvalidOperationException exception) when (exception.InnerException is ArgumentException or NotSupportedException)
        {
            return InvalidBody();
        }
        if (body is null)
            return InvalidBody();

        var errors = new Dictionary<string, string[]>();
        if (!GeographicCoordinates.IsValidLatitude(body.Latitude))
            errors["latitude"] = ["Usa una latitud finita entre -90 y 90."];
        if (!GeographicCoordinates.IsValidLongitude(body.Longitude))
            errors["longitude"] = ["Usa una longitud finita entre -180 y 180."];
        if (body.MunicipalityId is not Guid municipality || municipality == Guid.Empty)
            errors["municipalityId"] = ["Usa un UUID municipal válido y no vacío."];
        if (!GeoIncident.IsCategoryCode(body.CategoryCode))
            errors["categoryCode"] = ["Usa un código de categoría alfanumérico de hasta 64 caracteres."];
        if (!TryReferenceTime(body.ReferenceTime, out var referenceTime))
            errors["referenceTime"] = ["Usa una fecha ISO 8601 con zona explícita a partir de 1970 UTC."];
        if (body.ExcludeIncidentId == Guid.Empty)
            errors["excludeIncidentId"] = ["Usa un UUID no vacío o null."];
        var limit = body.Limit ?? DuplicateSearch.DefaultLimit;
        if (limit is < 1 or > DuplicateSearch.MaximumLimit)
            errors["limit"] = [$"Usa un entero entre 1 y {DuplicateSearch.MaximumLimit}."];
        if (errors.Count != 0)
            return Results.ValidationProblem(errors);

        var query = new DuplicateSearchQuery(new GeographicCoordinates(body.Latitude!.Value, body.Longitude!.Value),
            body.MunicipalityId!.Value, body.CategoryCode!, referenceTime, body.ExcludeIncidentId, limit);
        var result = await search.SearchAsync(query, cancellationToken);
        return result.Rejection is { } reason
            ? Results.Problem(
                statusCode: reason is "ambiguous_territory" or "municipality_mismatch"
                    ? StatusCodes.Status409Conflict : StatusCodes.Status422UnprocessableEntity,
                title: "La ubicación no se puede asignar al municipio solicitado.",
                extensions: new Dictionary<string, object?> { ["reason"] = reason })
            : Results.Ok(new { result.Candidates });
    }

    private static bool TryReferenceTime(JsonElement field, out DateTimeOffset value)
    {
        value = default;
        if (field.ValueKind != JsonValueKind.String || field.GetString() is not { Length: >= 20 } text ||
            !(text.EndsWith('Z') || text[^6] is '+' or '-') || !field.TryGetDateTimeOffset(out var parsed))
            return false;
        value = parsed.ToUniversalTime();
        return value >= DateTimeOffset.UnixEpoch && value < DateTimeOffset.MaxValue;
    }

    private static IResult InvalidBody() => Results.ValidationProblem(new Dictionary<string, string[]>
    {
        ["body"] = ["Envía un objeto JSON con los tipos de datos requeridos."]
    });

    private sealed record DuplicateRequest(
        [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Latitude,
        [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Longitude,
        Guid? MunicipalityId, string? CategoryCode, JsonElement ReferenceTime, Guid? ExcludeIncidentId,
        [property: JsonNumberHandling(JsonNumberHandling.Strict)] int? Limit);
}
