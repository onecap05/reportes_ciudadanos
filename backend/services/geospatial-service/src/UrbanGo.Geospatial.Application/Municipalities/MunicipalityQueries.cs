using NetTopologySuite.Geometries;
using UrbanGo.Geospatial.Application.Locations;
using UrbanGo.Geospatial.Domain.Entities;
using UrbanGo.Geospatial.Domain.Locations;

namespace UrbanGo.Geospatial.Application.Municipalities;

public sealed record MunicipalitySummary(Guid Id, string Name, string StateCode, string MunicipalityCode,
    bool IsActive);

public sealed record MunicipalityDetail(Guid Id, string Name, string StateCode, string MunicipalityCode,
    bool IsActive, DateTimeOffset CreatedAt, DateTimeOffset? UpdatedAt);

public sealed record MunicipalityBoundary(MunicipalitySummary Municipality, MultiPolygon Geometry);

public sealed record ImportResult(int Inserted, int Updated, int Unchanged);

public interface IMunicipalityRepository
{
    Task<IReadOnlyList<MunicipalitySummary>> ListAsync(bool includeInactive, CancellationToken cancellationToken);
    Task<MunicipalityDetail?> GetAsync(Guid id, CancellationToken cancellationToken);
    Task<MunicipalityBoundary?> GetBoundaryAsync(Guid id, CancellationToken cancellationToken);
    // Up to two covering municipalities, with interior matches before boundary-only matches.
    Task<IReadOnlyList<TerritorialMatch>> FindTerritorialMatchesAsync(GeographicCoordinates coordinates,
        CancellationToken cancellationToken);
    Task<ImportResult> ImportAsync(IReadOnlyList<Municipality> municipalities, CancellationToken cancellationToken);
    Task<bool> SetActiveAsync(string stateCode, string municipalityCode, bool active,
        CancellationToken cancellationToken);
}

public sealed class MunicipalityQueries(IMunicipalityRepository repository)
{
    public Task<IReadOnlyList<MunicipalitySummary>> ListAsync(bool includeInactive, CancellationToken cancellationToken)
        => repository.ListAsync(includeInactive, cancellationToken);

    public Task<MunicipalityDetail?> GetAsync(Guid id, CancellationToken cancellationToken)
        => repository.GetAsync(id, cancellationToken);

    public Task<MunicipalityBoundary?> GetBoundaryAsync(Guid id, CancellationToken cancellationToken)
        => repository.GetBoundaryAsync(id, cancellationToken);
}
