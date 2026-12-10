using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using UrbanGo.Incident.Application.Management;

namespace UrbanGo.Incident.Infrastructure.Routing;

public sealed class OsrmRoadRouter(HttpClient http, RoutePlanningOptions options) : IRoadRouter
{
    public string Name => "osrm";
    public bool IsConfigured => http.BaseAddress is not null;

    public async Task<RoadMatrix> MatrixAsync(IReadOnlyList<RoutePoint> points, CancellationToken ct)
    {
        var table = await GetAsync<OsrmTable>(TablePath(points), ct);
        if (table.Code != "NoSegment") return await ParseTableAsync(table, points, ct);

        // OSRM rejects the whole Table if any point cannot snap. Check individual
        // points only in that case, then obtain one matrix for the remaining points.
        var snappable = new bool[points.Count];
        await Parallel.ForEachAsync(Enumerable.Range(0, points.Count),
            new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = ct }, async (index, token) =>
            {
                var nearest = await GetAsync<OsrmNearest>(Path("nearest", [points[index]], "number=1"), token);
                snappable[index] = nearest.Code switch
                {
                    "NoSegment" => false,
                    "Ok" when nearest.Waypoints is { Length: 1 } => IsNearby(nearest.Waypoints[0]),
                    _ => throw InvalidResponse()
                };
            });

        var usable = Enumerable.Range(0, points.Count).Where(index => snappable[index]).ToArray();
        var costs = Enumerable.Range(0, points.Count).Select(_ => new RoadCost?[points.Count]).ToArray();
        if (usable.Length >= 2)
        {
            var subsetPoints = usable.Select(i => points[i]).ToArray();
            var subset = await ParseTableAsync(await GetAsync<OsrmTable>(TablePath(subsetPoints), ct), subsetPoints, ct);
            for (var i = 0; i < usable.Length; i++)
            {
                snappable[usable[i]] = subset.Snappable[i];
                for (var j = 0; j < usable.Length; j++) costs[usable[i]][usable[j]] = subset.Costs[i][j];
            }
        }
        return new(costs, snappable);
    }

    public async Task<RoadPath> RouteAsync(IReadOnlyList<RoutePoint> points, CancellationToken ct)
    {
        var response = await GetAsync<OsrmRoute>(
            Path("route", points, "overview=full&geometries=geojson&steps=false&alternatives=false&continue_straight=false"), ct);
        if (response.Code is "NoRoute" or "NoSegment")
            throw UnreachableItinerary();
        if (response.Code != "Ok" || response.Routes is not [ { } route ] ||
            response.Waypoints?.Length != points.Count || route.Legs?.Length != points.Count - 1 ||
            route.Geometry is not { Type: "LineString", Coordinates.Length: >= 2 } geometry ||
            !geometry.Coordinates.All(IsPosition))
            throw InvalidResponse();

        var total = ReadCost(route.Distance, route.Duration);
        var legs = route.Legs.Select(leg => leg is null ? throw InvalidResponse() : ReadCost(leg.Distance, leg.Duration)).ToArray();
        var nearby = response.Waypoints.Select(IsNearby).ToArray();
        if (nearby.Contains(false)) throw UnreachableItinerary();
        return new(geometry, total, legs,
            response.Waypoints.Select(point => new RoutePoint(point!.Location![1], point.Location[0])).ToArray());
    }

    private async Task<RoadMatrix> ParseTableAsync(OsrmTable table, IReadOnlyList<RoutePoint> points, CancellationToken ct)
    {
        var count = points.Count;
        if (table.Code == "NoTable")
            throw new RoutePlanningException("matrix_unreachable", "OSRM no encontró conexiones transitables entre los puntos enviados.");
        if (table.Code != "Ok" || table.Durations?.Length != count || table.Distances?.Length != count ||
            table.Sources?.Length != count || table.Destinations?.Length != count)
            throw InvalidResponse();

        var snappable = table.Sources.Zip(table.Destinations, (source, destination) => IsNearby(source) & IsNearby(destination)).ToArray();
        var rows = new RoadCost?[count][];
        var recheck = new List<(int Source, int Destination)>();
        for (var source = 0; source < count; source++)
        {
            var distances = table.Distances[source];
            var durations = table.Durations[source];
            if (distances?.Length != count || durations?.Length != count) throw InvalidResponse();
            rows[source] = new RoadCost?[count];
            for (var destination = 0; destination < count; destination++)
            {
                var distance = distances[destination];
                var duration = durations[destination];
                if (distance is null && duration is null) continue;
                // MLD can emit a negative distance for a zero-duration connection
                // between nearby snaps. Obtain the directed cost from Route instead.
                if (source != destination && duration == 0 && distance is < 0 && double.IsFinite(distance.Value))
                {
                    if (snappable[source] && snappable[destination]) recheck.Add((source, destination));
                    continue;
                }
                rows[source][destination] = ReadCost(distance, duration);
            }
        }
        await Parallel.ForEachAsync(recheck, new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = ct },
            async (cell, token) =>
            {
                try
                {
                    var path = await RouteAsync([points[cell.Source], points[cell.Destination]], token);
                    rows[cell.Source][cell.Destination] = path.Total;
                }
                catch (RoutePlanningException exception) when (exception.Reason == "itinerary_unreachable")
                {
                    // Leave this directed cell disconnected.
                }
            });
        return new(rows, snappable);
    }

    private bool IsNearby(OsrmWaypoint? waypoint)
    {
        if (waypoint is null || !IsPosition(waypoint.Location) || !IsMetric(waypoint.Distance)) throw InvalidResponse();
        return waypoint.Distance <= options.MaxSnapMeters + 0.5;
    }

    private string TablePath(IReadOnlyList<RoutePoint> points) => Path("table", points, "annotations=duration,distance");

    private string Path(string service, IReadOnlyList<RoutePoint> points, string query)
    {
        var coordinates = string.Join(';', points.Select(point => FormattableString.Invariant($"{point.Longitude:0.0000000},{point.Latitude:0.0000000}")));
        var radiuses = string.Join(';', Enumerable.Repeat(options.MaxSnapMeters.ToString(CultureInfo.InvariantCulture), points.Count));
        return $"/{service}/v1/driving/{coordinates}?{query}&radiuses={radiuses}&generate_hints=false";
    }

    private async Task<T> GetAsync<T>(string path, CancellationToken ct) where T : OsrmResponse
    {
        if (!IsConfigured) throw Unavailable();
        try
        {
            using var response = await http.GetAsync(path, ct);
            if ((int)response.StatusCode >= 500 || response.StatusCode == HttpStatusCode.TooManyRequests) throw Unavailable();
            var body = await response.Content.ReadFromJsonAsync<T>(cancellationToken: ct);
            if (body is null || string.IsNullOrWhiteSpace(body.Code) || !response.IsSuccessStatusCode && body.Code == "Ok")
                throw InvalidResponse();
            return body;
        }
        catch (HttpRequestException exception) when (exception.HttpRequestError == HttpRequestError.ConfigurationLimitExceeded)
        {
            throw InvalidResponse();
        }
        catch (HttpRequestException) { throw Unavailable(); }
        catch (JsonException) { throw InvalidResponse(); }
    }

    private static bool IsPosition(double[]? value) => value is [var lon, var lat] && new RoutePoint(lat, lon).IsValid();
    private static bool IsMetric(double? value) => value is >= 0 && double.IsFinite(value.Value);
    private static RoadCost ReadCost(double? distance, double? duration) => IsMetric(distance) && IsMetric(duration)
        ? new(distance!.Value, duration!.Value) : throw InvalidResponse();

    private static RoutePlanningException InvalidResponse() =>
        new("routing_invalid_response", "El proveedor devolvió datos de ruta incompletos o incompatibles.");
    private static RoutePlanningException UnreachableItinerary() =>
        new("itinerary_unreachable", "OSRM no encontró un recorrido válido para el orden de visitas propuesto.");
    private static RoutePlanningException Unavailable() =>
        new("routing_unavailable", "El servicio de cálculo de rutas no está disponible. Inténtalo nuevamente.");

    private abstract record OsrmResponse(string? Code);
    private sealed record OsrmWaypoint(double[]? Location, double? Distance);
    private sealed record OsrmNearest(string? Code, OsrmWaypoint?[]? Waypoints) : OsrmResponse(Code);
    private sealed record OsrmTable(string? Code, double?[]?[]? Durations, double?[]?[]? Distances,
        OsrmWaypoint?[]? Sources, OsrmWaypoint?[]? Destinations) : OsrmResponse(Code);
    private sealed record OsrmLeg(double? Distance, double? Duration);
    private sealed record OsrmItinerary(RouteGeometry? Geometry, double? Distance, double? Duration, OsrmLeg?[]? Legs);
    private sealed record OsrmRoute(string? Code, OsrmItinerary?[]? Routes, OsrmWaypoint?[]? Waypoints) : OsrmResponse(Code);
}
