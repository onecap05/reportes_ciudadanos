using System.Net;
using System.Text.Json;
using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Api.Integrations;

internal sealed class GeospatialDuplicateClient(HttpClient http, IConfiguration configuration) : IDuplicateLookup
{
    public const string CredentialHeader = "X-UrbanGo-Geospatial-Token";

    public async Task<DuplicateSearch> FindAsync(DuplicateLookup lookup, CancellationToken cancellationToken)
    {
        var token = configuration["Geospatial:InternalToken"];
        if (string.IsNullOrWhiteSpace(token)) return new([], Unavailable: true);

        using var request = new HttpRequestMessage(HttpMethod.Post, "/internal/duplicates/candidates")
        {
            Content = JsonContent.Create(lookup)
        };
        if (!request.Headers.TryAddWithoutValidation(CredentialHeader, token))
            return new([], Unavailable: true);

        try
        {
            using var response = await http.SendAsync(request, cancellationToken);
            if (response.StatusCode == HttpStatusCode.OK)
            {
                var result = await response.Content.ReadFromJsonAsync<DuplicateResponse>(cancellationToken);
                return result?.Candidates is { } candidates
                    ? new(candidates.Where(row => row.IncidentId != Guid.Empty && double.IsFinite(row.DistanceMeters)
                        && row.DistanceMeters >= 0 && row.Confidence is not null
                        && row.Status is "Pending" or "InReview").ToArray())
                    : new([], Unavailable: true);
            }

            if (response.StatusCode is HttpStatusCode.Conflict or HttpStatusCode.UnprocessableEntity)
            {
                var problem = await response.Content.ReadFromJsonAsync<DuplicateProblem>(cancellationToken);
                return problem?.Reason switch
                {
                    "outside_coverage" => new([], Rejection: new(TerritoryOutcome.OutsideCoverage)),
                    "inactive_municipality" => new([], Rejection: new(TerritoryOutcome.InactiveMunicipality)),
                    "ambiguous_territory" or "municipality_mismatch" =>
                        new([], Rejection: new(TerritoryOutcome.AmbiguousTerritory)),
                    _ => new([], Unavailable: true)
                };
            }

            return new([], Unavailable: true);
        }
        catch (HttpRequestException) { return new([], Unavailable: true); }
        catch (JsonException) { return new([], Unavailable: true); }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return new([], Unavailable: true);
        }
    }

    private sealed record DuplicateResponse(DuplicateCandidate[] Candidates);
    private sealed record DuplicateProblem(string Reason);
}
