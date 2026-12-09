using System.Globalization;
using System.Text.Json.Serialization;
using NetTopologySuite.Geometries;
using UrbanGo.Geospatial.Application.Incidents;
using UrbanGo.Geospatial.Domain.Incidents;

namespace UrbanGo.Geospatial.Api;

internal static class ClusterEndpoints
{
    public static void MapClusterEndpoints(this WebApplication app)
    {
        app.MapGet("/clusters", (HttpRequest request, ClusterAnalysis analysis, TimeProvider clock, CancellationToken token) =>
            AnalyzeAsync(request, analysis, clock, false, token));
        app.MapGet("/hotspots", (HttpRequest request, ClusterAnalysis analysis, TimeProvider clock, CancellationToken token) =>
            AnalyzeAsync(request, analysis, clock, true, token));
        app.MapGet("/internal/priority/concentration", OperationalAsync);
    }

    private static async Task<IResult> OperationalAsync(HttpContext context, InternalServiceCredential credential,
        ClusterAnalysis analysis, TimeProvider clock, CancellationToken cancellationToken)
    {
        context.Response.Headers.CacheControl = "no-store";
        if (!credential.Allows(context.Request.Headers)) return Results.Unauthorized();

        var input = new AnalysisInput(context.Request.Query);
        var query = input.Read(clock.GetUtcNow());
        if (input.Errors.Count > 0) return Results.ValidationProblem(input.Errors);
        var snapshot = await analysis.AnalyzeAsync(query with { Operational = true }, cancellationToken);
        if (snapshot is null) return Results.NotFound();
        if (snapshot.ExceedsInputLimit) return InputLimit();

        var hotspots = ClusterAnalysis.Hotspots(snapshot).ToDictionary(item => item.Group.ClusterId, item => item.Level);
        return Results.Ok(new
        {
            query.MunicipalityId, query.From, query.To, query.EpsMeters, query.MinPoints,
            snapshot.IsolatedIncidentIds,
            clusters = snapshot.Clusters.Select(group => new
            {
                group.ClusterId, group.IncidentCount, group.IncidentIds,
                level = hotspots.GetValueOrDefault(group.ClusterId).ToString().ToLowerInvariant()
            })
        });
    }

    private static async Task<IResult> AnalyzeAsync(HttpRequest request, ClusterAnalysis analysis, TimeProvider clock,
        bool hotspots, CancellationToken cancellationToken)
    {
        var input = new AnalysisInput(request.Query);
        var query = input.Read(clock.GetUtcNow());
        var limit = hotspots ? input.HotspotLimit() : (int?)null;
        var geoJson = input.ReadGeoJson();
        if (input.Errors.Count > 0)
            return Results.ValidationProblem(input.Errors);

        var snapshot = await analysis.AnalyzeAsync(query, cancellationToken);
        if (snapshot is null)
            return Results.Problem(statusCode: StatusCodes.Status404NotFound, title: "Municipio activo no disponible.");
        if (snapshot.ExceedsInputLimit) return InputLimit();

        var matchingHotspots = hotspots ? ClusterAnalysis.Hotspots(snapshot) : [];
        var visible = hotspots
            ? matchingHotspots.Take(limit!.Value).Select(item => new ClusterView(item.Group, item.PredominantCategory,
                item.Level.ToString().ToLowerInvariant())).ToArray()
            : snapshot.Clusters.Select(group => new ClusterView(group)).ToArray();
        var parameters = new
        {
            query.MunicipalityId, query.CategoryCode, query.Status, query.From, query.To, query.EpsMeters, query.MinPoints,
            snapshot.ProjectedSrid, ClusterPolicy.FootprintBufferMeters, limit
        };
        var metrics = new AnalysisMetrics(snapshot.InputCount, snapshot.Clusters.Count,
            snapshot.InputCount - snapshot.IsolatedIncidentIds.Count, snapshot.IsolatedIncidentIds.Count,
            hotspots ? matchingHotspots.Count : null, hotspots ? visible.Length : null);
        var isolated = hotspots ? null : snapshot.IsolatedIncidentIds;
        if (geoJson)
            return Results.Json(new
            {
                type = "FeatureCollection", parameters, metrics, isolatedIncidentIds = isolated,
                features = visible.Select(item => new
                {
                    type = "Feature", id = item.Group.ClusterId, geometry = item.Group.Footprint,
                    properties = item.Properties
                }).ToArray()
            }, GeospatialEndpoints.GeoJsonOptions, contentType: "application/geo+json");

        var items = visible.Select(item => new { item.Properties, footprint = item.Group.Footprint }).ToArray();
        return hotspots
            ? Results.Json(new { parameters, metrics, hotspots = items }, GeospatialEndpoints.GeoJsonOptions)
            : Results.Json(new { parameters, metrics, clusters = items, isolatedIncidentIds = isolated },
                GeospatialEndpoints.GeoJsonOptions);
    }

    private static IResult InputLimit() => Results.Problem(
        statusCode: StatusCodes.Status422UnprocessableEntity,
        title: "Demasiados incidentes para el análisis. Reduce el período o filtra por categoría o estado.",
        extensions: new Dictionary<string, object?>
        {
            ["reason"] = "analysis_input_limit", ["maximumIncidents"] = ClusterPolicy.MaximumInput
        });

    private sealed record AnalysisMetrics(int IncidentCount, int ClusterCount, int ClusteredIncidentCount,
        int IsolatedIncidentCount,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? HotspotCount,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? ReturnedHotspotCount);

    private sealed record ClusterView(ClusterGroup Group, string? PredominantCategory = null, string? Level = null)
    {
        public ClusterProperties Properties => new(Group.ClusterId, Group.MunicipalityId, Group.IncidentCount,
            new GeographicCenter(Group.Longitude, Group.Latitude),
            Group.ApproximateAreaSquareMeters, Group.IncidentsPerSquareKilometer,
            Group.CategoryCounts, Group.StatusCounts, Group.AgeDays, PredominantCategory, Level);
    }

    private sealed record GeographicCenter(double Longitude, double Latitude);

    private sealed record ClusterProperties(int ClusterId, Guid MunicipalityId, int IncidentCount, GeographicCenter Center,
        double ApproximateAreaSquareMeters, double IncidentsPerSquareKilometer, IReadOnlyDictionary<string, int> CategoryCounts,
        IReadOnlyDictionary<string, int> StatusCounts, ClusterAge AgeDays,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? PredominantCategory,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Level);

    private sealed class AnalysisInput(IQueryCollection query)
    {
        private static readonly string[] TimeFormats = ["yyyy-MM-dd'T'HH:mm:ssK", "yyyy-MM-dd'T'HH:mm:ss.FFFFFFFK"];
        public Dictionary<string, string[]> Errors { get; } = [];

        public ClusterQuery Read(DateTimeOffset now)
        {
            if (!Guid.TryParse(Value("municipalityId"), out var municipalityId) || municipalityId == Guid.Empty)
                Errors.TryAdd("municipalityId", ["Indica un UUID municipal válido y no vacío."]);
            var category = Value("categoryCode");
            if (category is not null && !GeoIncident.IsCategoryCode(category))
                Errors.TryAdd("categoryCode", ["Usa un código de categoría válido de hasta 64 caracteres."]);
            var status = Value("status");
            if (status is not null)
            {
                if (GeoIncident.TryReadStatus(status, out var parsed))
                    status = parsed.ToString();
                else
                    Errors.TryAdd("status", ["Usa un estado de incidente válido."]);
            }

            var to = Date("to") ?? now;
            var from = Date("from") ?? to.AddDays(-ClusterPolicy.DefaultWindowDays);
            if (!ClusterAnalysis.IsValidPeriod(from, to))
                Errors.TryAdd("period", ["Usa un intervalo ascendente de hasta 90 días a partir de 1970 UTC."]);
            var eps = ClusterPolicy.DefaultEpsMeters;
            if (Value("epsMeters") is { } radius &&
                (!double.TryParse(radius, NumberStyles.Float, CultureInfo.InvariantCulture, out eps) ||
                 !ClusterPolicy.IsValidEps(eps)))
                Errors.TryAdd("epsMeters", ["Usa una distancia finita de 5 a 1000 metros."]);
            var points = Integer("minPoints", ClusterPolicy.DefaultMinPoints, ClusterPolicy.IsValidMinPoints,
                "Usa un entero de 2 a 30.");
            return new(municipalityId, category, status, from, to, eps, points);
        }

        public int HotspotLimit() => Integer("limit", ClusterPolicy.DefaultHotspotLimit,
            value => value is >= 1 and <= ClusterPolicy.MaximumHotspotLimit, "Usa un entero de 1 a 100.");

        public bool ReadGeoJson()
        {
            var format = Value("format");
            if (format is not (null or "json" or "geojson"))
                Errors.TryAdd("format", ["Usa json o geojson."]);
            return format == "geojson";
        }

        private DateTimeOffset? Date(string name)
        {
            var text = Value(name);
            if (text is null)
                return null;
            if (text.Length >= 20 && (text.EndsWith('Z') || text[^6] is '+' or '-') &&
                DateTimeOffset.TryParseExact(text, TimeFormats, CultureInfo.InvariantCulture, DateTimeStyles.None, out var date) &&
                date >= DateTimeOffset.UnixEpoch && date < DateTimeOffset.MaxValue)
                return date.ToUniversalTime();
            Errors.TryAdd(name, ["Usa una fecha ISO 8601 a partir de 1970 UTC con zona explícita."]);
            return null;
        }

        private int Integer(string name, int fallback, Func<int, bool> valid, string message)
        {
            var text = Value(name);
            if (text is null)
                return fallback;
            if (int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var value) && valid(value))
                return value;
            Errors.TryAdd(name, [message]);
            return fallback;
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
