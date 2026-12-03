using UrbanGo.Geospatial.Application.Locations;
using UrbanGo.Geospatial.Domain.Incidents;
using UrbanGo.Geospatial.Domain.Locations;

namespace UrbanGo.Geospatial.Application.Incidents;

public sealed record DuplicateSearchQuery(GeographicCoordinates Center, Guid MunicipalityId, string CategoryCode,
    DateTimeOffset ReferenceTime, Guid? ExcludeIncidentId, int Limit);

public sealed record DuplicateCandidate(Guid IncidentId, double DistanceMeters, string CategoryCode, string Status,
    int Score, string Confidence, string[] Reasons);

public sealed record DuplicateSearchResult(IReadOnlyList<DuplicateCandidate> Candidates, string? Rejection = null);

public interface IDuplicateCandidateRepository
{
    Task<IReadOnlyList<ScoredDuplicate>> SearchAsync(DuplicateSearchQuery query, DuplicatePolicy policy,
        CancellationToken cancellationToken);
}

public sealed class DuplicatePolicies(DuplicatePolicy fallback, IReadOnlyDictionary<string, DuplicatePolicy> categories)
{
    public DuplicatePolicy ForCategory(string code) => categories.GetValueOrDefault(code, fallback);
}

public sealed class DuplicateSearch(LocationValidation validation, IDuplicateCandidateRepository repository,
    DuplicatePolicies policies)
{
    public const int DefaultLimit = 10;
    public const int MaximumLimit = 25;

    public async Task<DuplicateSearchResult> SearchAsync(DuplicateSearchQuery query, CancellationToken cancellationToken)
    {
        var territory = await validation.ValidateAsync(query.Center, cancellationToken);
        var rejection = territory.Outcome switch
        {
            LocationOutcome.OutsideCoverage => "outside_coverage",
            LocationOutcome.InactiveMunicipality => "inactive_municipality",
            LocationOutcome.AmbiguousTerritory => "ambiguous_territory",
            _ when territory.Municipality?.Id != query.MunicipalityId => "municipality_mismatch",
            _ => null
        };
        if (rejection is not null)
            return new([], rejection);

        var policy = policies.ForCategory(query.CategoryCode);
        var rows = await repository.SearchAsync(query, policy, cancellationToken);
        return new(rows.Select(row => new DuplicateCandidate(row.Evidence.IncidentId, row.Evidence.DistanceMeters,
            row.Evidence.CategoryCode, row.Evidence.Status.ToString(), row.Score, DuplicatePolicy.Confidence(row.Score),
            policy.Explain(row.Evidence))).ToArray());
    }
}
