using NetTopologySuite.Geometries;
using UrbanGo.Geospatial.Domain.Incidents;

namespace UrbanGo.Geospatial.Application.Incidents;

public sealed record ClusterQuery(Guid MunicipalityId, string? CategoryCode, string? Status,
    DateTimeOffset From, DateTimeOffset To, double EpsMeters, int MinPoints, bool Operational = false);

public sealed record ClusterGroup(int ClusterId, Guid MunicipalityId, int IncidentCount, double Longitude,
    double Latitude, Geometry Footprint, double ApproximateAreaSquareMeters,
    IReadOnlyDictionary<string, int> CategoryCounts, IReadOnlyDictionary<string, int> StatusCounts,
    ClusterAge AgeDays, IReadOnlyList<Guid> IncidentIds)
{
    public double IncidentsPerSquareKilometer => IncidentCount * 1_000_000d / ApproximateAreaSquareMeters;
}

public sealed record ClusterAge(double Youngest, double Mean, double Oldest);

public sealed record ClusterSnapshot(int ProjectedSrid, int InputCount, IReadOnlyList<Guid> IsolatedIncidentIds,
    IReadOnlyList<ClusterGroup> Clusters)
{
    public bool ExceedsInputLimit => InputCount > ClusterPolicy.MaximumInput;
}

public sealed record Hotspot(ClusterGroup Group, string PredominantCategory, ConcentrationLevel Level);

public interface IClusterAnalysisRepository
{
    Task<ClusterSnapshot?> AnalyzeAsync(ClusterQuery query, CancellationToken cancellationToken);
}

public sealed class ClusterAnalysis(IClusterAnalysisRepository repository)
{
    public Task<ClusterSnapshot?> AnalyzeAsync(ClusterQuery query, CancellationToken cancellationToken) =>
        repository.AnalyzeAsync(query, cancellationToken);

    public static IReadOnlyList<Hotspot> Hotspots(ClusterSnapshot snapshot) => snapshot.Clusters
        .Select(group => (Group: group, Level: ClusterPolicy.Concentration(group.IncidentCount, group.IncidentsPerSquareKilometer)))
        .Where(item => item.Level != ConcentrationLevel.None)
        .Select(item => new Hotspot(item.Group, item.Group.CategoryCounts
            .OrderByDescending(category => category.Value).ThenBy(category => category.Key, StringComparer.Ordinal).First().Key,
            item.Level))
        .OrderByDescending(item => item.Level)
        .ThenByDescending(item => item.Group.IncidentCount)
        .ThenByDescending(item => item.Group.IncidentsPerSquareKilometer)
        .ThenBy(item => item.Group.ClusterId)
        .ToArray();

    public static bool IsValidPeriod(DateTimeOffset from, DateTimeOffset to) =>
        from >= DateTimeOffset.UnixEpoch && to < DateTimeOffset.MaxValue &&
        from < to && to - from <= TimeSpan.FromDays(ClusterPolicy.MaximumWindowDays);
}
