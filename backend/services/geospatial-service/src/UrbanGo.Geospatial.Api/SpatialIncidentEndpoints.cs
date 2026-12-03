using System.Globalization;
using NetTopologySuite.Geometries;
using UrbanGo.Geospatial.Application.Incidents;
using UrbanGo.Geospatial.Domain.Incidents;
using UrbanGo.Geospatial.Domain.Locations;

namespace UrbanGo.Geospatial.Api;

internal static class SpatialIncidentEndpoints
{
    public static void MapSpatialIncidentEndpoints(this WebApplication app)
    {
        var incidents = app.MapGroup("/incidents");
        incidents.MapGet("/nearby", NearbyAsync);
        incidents.MapGet("/in-bounds", InBoundsAsync);
    }

    private static async Task<IResult> NearbyAsync(HttpRequest request, SpatialIncidentQueries queries,
        CancellationToken cancellationToken)
    {
        var input = new SpatialQueryInput(request.Query);
        var latitude = input.Coordinate("latitude", true);
        var longitude = input.Coordinate("longitude", false);
        var radius = input.Number("radiusMeters", SpatialQueryRules.HasValidRadius, "Usa un radio de 1 a 50000 metros.");
        var filters = input.Filters();
        var geoJson = input.WantsGeoJson();
        if (input.Errors.Count > 0)
            return Results.ValidationProblem(input.Errors);

        var result = await queries.NearbyAsync(
            new NearbyQuery(new GeographicCoordinates(latitude, longitude), radius, filters), cancellationToken);
        return Render(result, geoJson);
    }

    private static async Task<IResult> InBoundsAsync(HttpRequest request, SpatialIncidentQueries queries,
        CancellationToken cancellationToken)
    {
        var input = new SpatialQueryInput(request.Query);
        var south = input.Coordinate("south", true);
        var west = input.Coordinate("west", false);
        var north = input.Coordinate("north", true);
        var east = input.Coordinate("east", false);
        if (input.Errors.Count == 0 && !SpatialQueryRules.HasValidBounds(south, west, north, east))
            input.Errors["bounds"] = ["Usa south < north y west < east, con hasta 5 grados por eje. Divide las áreas que cruzan el antimeridiano."];
        var filters = input.Filters();
        var after = input.Uuid("after");
        var geoJson = input.WantsGeoJson();
        if (input.Errors.Count > 0)
            return Results.ValidationProblem(input.Errors);

        var result = await queries.InBoundsAsync(new BoundsQuery(south, west, north, east, filters, after),
            cancellationToken);
        return Render(result, geoJson);
    }

    private static IResult Render(SpatialIncidentPage page, bool geoJson)
    {
        if (!geoJson)
            return Results.Ok(new
            {
                items = page.Items.Select(item => new
                {
                    item.IncidentId, item.MunicipalityId, item.CategoryCode, status = item.Status.ToString(),
                    latitude = item.Location.Y, longitude = item.Location.X, item.DistanceMeters
                }).ToArray(),
                page.NextCursor
            });

        return Results.Json(new
        {
            type = "FeatureCollection",
            features = page.Items.Select(item => new
            {
                type = "Feature", id = item.IncidentId, geometry = (Geometry)item.Location,
                properties = new
                {
                    item.IncidentId, item.MunicipalityId, item.CategoryCode,
                    status = item.Status.ToString(), item.DistanceMeters
                }
            }).ToArray(),
            page.NextCursor
        }, GeospatialEndpoints.GeoJsonOptions, contentType: "application/geo+json");
    }

    private sealed class SpatialQueryInput(IQueryCollection query)
    {
        public Dictionary<string, string[]> Errors { get; } = [];

        public double Coordinate(string name, bool latitude) =>
            Number(name, value => latitude
                ? GeographicCoordinates.IsValidLatitude(value)
                : GeographicCoordinates.IsValidLongitude(value),
                latitude ? "Usa una latitud finita entre -90 y 90." : "Usa una longitud finita entre -180 y 180.");

        public double Number(string name, Func<double, bool> valid, string error)
        {
            if (double.TryParse(Value(name), NumberStyles.Float, CultureInfo.InvariantCulture, out var number) &&
                valid(number))
                return number;
            Errors.TryAdd(name, [error]);
            return 0;
        }

        public Guid? Uuid(string name)
        {
            var value = Value(name);
            if (value is null)
                return null;
            if (Guid.TryParse(value, out var id) && id != Guid.Empty)
                return id;
            Errors.TryAdd(name, ["Usa un UUID válido y no vacío."]);
            return null;
        }

        public IncidentFilters Filters()
        {
            var municipality = Uuid("municipalityId");
            var category = Value("categoryCode");
            if (category is not null && !GeoIncident.IsCategoryCode(category))
                Errors.TryAdd("categoryCode", ["Usa un código alfanumérico válido de hasta 64 caracteres."]);

            GeoIncidentStatus? status = null;
            if (Value("status") is { } requestedStatus)
            {
                if (GeoIncident.TryReadStatus(requestedStatus, out var parsed))
                    status = parsed;
                else
                    Errors.TryAdd("status", ["Usa un estado de incidente válido."]);
            }

            var limit = SpatialQueryRules.DefaultLimit;
            if (Value("limit") is { } requestedLimit &&
                (!int.TryParse(requestedLimit, NumberStyles.None, CultureInfo.InvariantCulture, out limit) ||
                 limit is < 1 or > SpatialQueryRules.MaximumLimit))
                Errors.TryAdd("limit", ["Usa un límite entero entre 1 y 100."]);

            return new(municipality, category, status, limit);
        }

        public bool WantsGeoJson()
        {
            var format = Value("format");
            if (format is not (null or "json" or "geojson"))
                Errors.TryAdd("format", ["Usa json o geojson."]);
            return format == "geojson";
        }

        private string? Value(string name)
        {
            if (!query.TryGetValue(name, out var values))
                return null;
            if (values.Count == 1)
                return values[0];
            Errors.TryAdd(name, ["Usa un solo valor."]);
            return null;
        }
    }
}
