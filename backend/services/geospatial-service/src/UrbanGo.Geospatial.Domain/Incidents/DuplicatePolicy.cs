using System.Linq.Expressions;

namespace UrbanGo.Geospatial.Domain.Incidents;

public sealed record DuplicatePolicy(int RadiusMeters, int WindowDays, int MinimumScore)
{
    public double WindowHours => WindowDays * 24d;

    public bool IsValid => RadiusMeters is >= 1 and <= 3000 && WindowDays is >= 1 and <= 180 &&
        MinimumScore is >= 0 and <= 100;

    public static IReadOnlyList<GeoIncidentStatus> EligibleStatuses { get; } = Array.AsReadOnly(
        new[] { GeoIncidentStatus.Pending, GeoIncidentStatus.InReview, GeoIncidentStatus.Assigned, GeoIncidentStatus.InProgress });

    // Keep the ranking expression in the domain so PostGIS can return the exact top results.
    public Expression<Func<DuplicateEvidence, ScoredDuplicate>> Rank()
    {
        var hours = WindowHours;
        var radius = (double)RadiusMeters;
        return evidence => new ScoredDuplicate
        {
            Evidence = evidence,
            Score = (int)Math.Floor(45 + 35 * (1 - evidence.DistanceMeters / radius) +
                20 * (1 - evidence.AgeHours / hours) + 0.5)
        };
    }

    public string[] Explain(DuplicateEvidence evidence) =>
        evidence.AgeHours <= WindowHours / 4
            ? ["same_category", "nearby_location", "active_status", "recent_incident"]
            : ["same_category", "nearby_location", "active_status"];

    public static string Confidence(int score) => score switch
    {
        >= 85 => "high",
        >= 70 => "medium",
        _ => "low"
    };
}

public sealed class DuplicateEvidence
{
    public required Guid IncidentId { get; init; }
    public required string CategoryCode { get; init; }
    public required GeoIncidentStatus Status { get; init; }
    public required double DistanceMeters { get; init; }
    public required double AgeHours { get; init; }
}

public sealed class ScoredDuplicate
{
    public required DuplicateEvidence Evidence { get; init; }
    public required int Score { get; init; }
}
