using System.Text.Json;
using NetTopologySuite.Geometries;
using NetTopologySuite.IO.Converters;
using UrbanGo.Geospatial.Application;
using UrbanGo.Geospatial.Application.Municipalities;

namespace UrbanGo.Geospatial.Api;

internal static class GeospatialEndpoints
{
    internal static readonly JsonSerializerOptions GeoJsonOptions = new(JsonSerializerDefaults.Web)
    {
        Converters = { new GeoJsonConverterFactory(false, "id", RingOrientationOption.EnforceRfc9746) }
    };

    public static void MapGeospatialEndpoints(this WebApplication app)
    {
        app.MapGet("/ready", ReadyAsync);
        app.MapPost("/locations/validate", LocationValidationEndpoint.ValidateAsync);
        var municipalities = app.MapGroup("/municipalities");
        municipalities.MapGet("", ListAsync);
        municipalities.MapGet("/{id}", DetailsAsync);
        municipalities.MapGet("/{id}/boundary", BoundaryAsync);
    }

    private static async Task<IResult> ReadyAsync(IGeospatialReadiness readiness, CancellationToken cancellationToken)
    {
        var ready = await readiness.IsReadyAsync(cancellationToken);
        return Results.Json(new { service = "geospatial-service", status = ready ? "ready" : "unavailable" },
            statusCode: ready ? StatusCodes.Status200OK : StatusCodes.Status503ServiceUnavailable);
    }

    private static async Task<IResult> ListAsync(string? includeInactive, MunicipalityQueries queries,
        CancellationToken cancellationToken)
    {
        var includeAll = false;
        if (includeInactive is not null && !bool.TryParse(includeInactive, out includeAll))
            return InvalidParameter("includeInactive", "Usa true o false.");

        return Results.Ok(await queries.ListAsync(includeAll, cancellationToken));
    }

    private static async Task<IResult> DetailsAsync(string id, MunicipalityQueries queries,
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(id, out var municipalityId) || municipalityId == Guid.Empty)
            return InvalidParameter("id", "Usa un UUID válido y no vacío.");

        var result = await queries.GetAsync(municipalityId, cancellationToken);
        return result is null ? Results.NotFound() : Results.Ok(result);
    }

    private static async Task<IResult> BoundaryAsync(string id, MunicipalityQueries queries,
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(id, out var municipalityId) || municipalityId == Guid.Empty)
            return InvalidParameter("id", "Usa un UUID válido y no vacío.");

        var result = await queries.GetBoundaryAsync(municipalityId, cancellationToken);
        if (result is null)
            return Results.NotFound();

        // Use the base type so the GeoJSON geometry converter handles the serialization.
        Geometry geometry = result.Geometry;
        return Results.Json(new
        {
            type = "Feature",
            id = municipalityId,
            geometry,
            properties = result.Municipality
        }, GeoJsonOptions, contentType: "application/geo+json");
    }

    private static IResult InvalidParameter(string parameter, string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { [parameter] = [message] });
}
