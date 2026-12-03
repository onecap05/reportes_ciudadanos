using NetTopologySuite.Geometries;
using UrbanGo.Geospatial.Domain.Incidents;
using UrbanGo.Geospatial.Domain.Locations;

namespace UrbanGo.Geospatial.Application.Incidents;

public sealed record IncidentFilters(Guid? MunicipalityId, string? CategoryCode, GeoIncidentStatus? Status, int Limit);
public sealed record NearbyQuery(GeographicCoordinates Center, double RadiusMeters, IncidentFilters Filters);
public sealed record BoundsQuery(double South, double West, double North, double East, IncidentFilters Filters,
    Guid? After);
public sealed record SpatialIncident(Guid IncidentId, Guid MunicipalityId, string CategoryCode, GeoIncidentStatus Status,
    Point Location, double? DistanceMeters = null);
public sealed record SpatialIncidentPage(IReadOnlyList<SpatialIncident> Items, Guid? NextCursor = null);

public interface ISpatialIncidentRepository
{
    Task<SpatialIncidentPage> NearbyAsync(NearbyQuery query, CancellationToken cancellationToken);
    Task<SpatialIncidentPage> InBoundsAsync(BoundsQuery query, CancellationToken cancellationToken);
}

public sealed class SpatialIncidentQueries(ISpatialIncidentRepository repository)
{
    public Task<SpatialIncidentPage> NearbyAsync(NearbyQuery query, CancellationToken cancellationToken) =>
        repository.NearbyAsync(query, cancellationToken);
    public Task<SpatialIncidentPage> InBoundsAsync(BoundsQuery query, CancellationToken cancellationToken) =>
        repository.InBoundsAsync(query, cancellationToken);
}
