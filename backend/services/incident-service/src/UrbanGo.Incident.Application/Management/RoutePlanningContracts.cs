using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Application.Management;

public sealed class RoutePlanningOptions
{
    public int MaxStops { get; init; } = 20;
    public int MaxSnapMeters { get; init; } = 100;
    public int TimeoutSeconds { get; init; } = 8;
    public int PrioritySecondsPerPoint { get; init; } = 4;

    public bool IsValid() => MaxStops is >= 1 and <= 20 && MaxSnapMeters is >= 10 and <= 500 &&
        TimeoutSeconds is >= 1 and <= 30 && PrioritySecondsPerPoint is >= 0 and <= 60;
}

public readonly record struct RoutePoint(double Latitude, double Longitude)
{
    public bool IsValid() => double.IsFinite(Latitude) && Latitude is >= -85.051128 and <= 85.051128 &&
        double.IsFinite(Longitude) && Longitude is >= -180 and <= 180;
}

public sealed record PlanRoute(RoutePoint Start, RoutePoint? End, IReadOnlyList<Guid> OrderIds, string Criterion, bool FixedOrder = false);
public sealed record RouteOrder(Guid OrderId, Guid IncidentId, Guid WorkerId, WorkOrderStatus OrderStatus,
    IncidentStatus IncidentStatus, double Latitude, double Longitude, Guid? CrewId = null)
{
    public RoutePoint Position => new(Latitude, Longitude);
}

public interface IRouteOrderReader
{
    Task<IReadOnlyList<RouteOrder>> ReadAsync(Guid municipalityId, IReadOnlyList<Guid> orderIds, CancellationToken ct);
}

public sealed record RoadCost(double DistanceMeters, double DurationSeconds);
public sealed record RoadMatrix(RoadCost?[][] Costs, bool[] Snappable);
public sealed record RouteGeometry(string Type, double[][] Coordinates);
public sealed record RoadPath(RouteGeometry Geometry, RoadCost Total, RoadCost[] Legs, RoutePoint[] Waypoints);

public interface IRoadRouter
{
    string Name { get; }
    bool IsConfigured { get; }
    Task<RoadMatrix> MatrixAsync(IReadOnlyList<RoutePoint> points, CancellationToken ct);
    Task<RoadPath> RouteAsync(IReadOnlyList<RoutePoint> points, CancellationToken ct);
}

public sealed record UnplannedOrder(Guid OrderId, string Reason);
public sealed class RoutePlanningException(string reason, string message,
    IReadOnlyList<UnplannedOrder>? excludedOrders = null) : Exception(message)
{
    public string Reason { get; } = reason;
    public IReadOnlyList<UnplannedOrder>? ExcludedOrders { get; } = excludedOrders;
}

public sealed record RouteStop(int Sequence, Guid OrderId, Guid IncidentId, WorkOrderStatus OrderStatus,
    RoutePoint Position, RoutePoint RoadPosition, string? PriorityLevel, int? PriorityScore);
public sealed record TravelLeg(int Sequence, RoutePoint From, RoutePoint To, double DistanceMeters, double TravelDurationSeconds);
public sealed record RoutePreview(Guid MunicipalityId, string Criterion, string MethodologyVersion, string PriorityMethodologyVersion,
    string RoutingProvider, DateTimeOffset CalculatedAt, string Status, RoutePoint Start, RoutePoint? End,
    IReadOnlyList<RouteStop> Stops, IReadOnlyList<UnplannedOrder> ExcludedOrders, IReadOnlyList<TravelLeg> Legs,
    double TotalDistanceMeters, double TravelDurationSeconds, double? WorkDurationSeconds, RouteGeometry Geometry,
    IReadOnlyList<string> Warnings)
{
    public Guid WorkerId { get; init; }
    public Guid? CrewId { get; init; }
    public bool FixedOrder { get; init; }
    public string? SaveToken { get; init; }
}
