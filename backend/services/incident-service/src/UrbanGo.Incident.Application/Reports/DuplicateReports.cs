using System.Text.Json.Serialization;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Application.Reports;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record DuplicateReportInput(string? CategoryCode,
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Latitude,
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Longitude)
{
    public Dictionary<string, string[]> Validate() => ReportInput.ValidateLocation(CategoryCode, Latitude, Longitude);
}

public sealed record DuplicateCandidate(Guid IncidentId, double DistanceMeters, string CategoryCode, int Score, string Confidence)
{
    public string? Status { get; init; }
    public string? Title { get; init; }
    public string? Folio { get; init; }
    public PublicIncidentAddress? Address { get; init; }
}
public sealed record DuplicateLookup(double Latitude, double Longitude, Guid MunicipalityId, string CategoryCode,
    DateTimeOffset ReferenceTime, Guid? ExcludeIncidentId, int Limit);
public sealed record DuplicateSearch(IReadOnlyList<DuplicateCandidate> Candidates, bool Unavailable = false,
    TerritoryValidation? Rejection = null);

public interface IDuplicateLookup
{
    Task<DuplicateSearch> FindAsync(DuplicateLookup lookup, CancellationToken cancellationToken);
}

public interface IReportSubmissionStore
{
    Task<Dictionary<Guid, PublicCandidateDetails>> EligibleTargetsAsync(Guid municipalityId, string categoryCode,
        Guid[] ids, CancellationToken cancellationToken);
    Task<ReportSubmission?> FindAsync(Guid citizenId, Guid submissionId, CancellationToken cancellationToken);
    Task<bool> TrySaveAsync(CancellationToken cancellationToken);
}

public sealed record ReportSubmission(CitizenReport Report, string Fingerprint);

public sealed class DuplicateReports(ITerritoryValidator territory, IDuplicateLookup lookup, IReportSubmissionStore submissions,
    TimeProvider clock)
{
    public async Task<DuplicateSearch> SearchAsync(DuplicateReportInput input, CancellationToken cancellationToken)
    {
        var location = await territory.ValidateAsync(input.Latitude!.Value, input.Longitude!.Value, cancellationToken);
        return location.IsAccepted
            ? await FindAtAsync(input, location.MunicipalityId!.Value, cancellationToken)
            : new([], Rejection: location);
    }

    internal async Task<DuplicateSearch> FindAtAsync(DuplicateReportInput input, Guid municipalityId, CancellationToken cancellationToken)
    {
        var request = new DuplicateLookup(input.Latitude!.Value, input.Longitude!.Value, municipalityId,
            input.CategoryCode!, clock.GetUtcNow(), null, 25);
        var result = await lookup.FindAsync(request, cancellationToken);
        for (var attempt = 0; result.Candidates.Count == 0 && !result.Unavailable && result.Rejection is null && attempt < 2; attempt++)
        {
            await Task.Delay(TimeSpan.FromMilliseconds(250 * (attempt + 1)), cancellationToken);
            result = await lookup.FindAsync(request, cancellationToken);
        }
        if (result.Rejection is not null || result.Unavailable || result.Candidates.Count == 0)
            return result;

        var compatible = await submissions.EligibleTargetsAsync(municipalityId, input.CategoryCode!,
            result.Candidates.Select(row => row.IncidentId).Distinct().ToArray(), cancellationToken);
        return new(result.Candidates.Where(candidate => compatible.ContainsKey(candidate.IncidentId)
                && candidate.CategoryCode == input.CategoryCode && candidate.Status is "Pending" or "InReview")
            .Select(candidate =>
            {
                var report = compatible[candidate.IncidentId];
                return candidate with
                {
                    Title = PublicReportText.Sanitize(report.Title),
                    Folio = report.Folio,
                    Address = report.Address
                };
            }).ToArray());
    }
}
