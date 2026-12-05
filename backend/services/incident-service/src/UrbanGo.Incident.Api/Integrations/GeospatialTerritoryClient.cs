using System.Net;
using System.Text.Json;
using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Api.Integrations;

internal sealed class GeospatialTerritoryClient(HttpClient http) : ITerritoryValidator
{
    public async Task<TerritoryValidation> ValidateAsync(double latitude, double longitude, CancellationToken cancellationToken)
    {
        var result = await SendAsync(latitude, longitude, cancellationToken);
        if (result.Outcome != TerritoryOutcome.Unavailable)
            return result;

        // Validation is read-only. Retry once before reporting an unavailable dependency.
        await Task.Delay(TimeSpan.FromMilliseconds(150), cancellationToken);
        return await SendAsync(latitude, longitude, cancellationToken);
    }

    private async Task<TerritoryValidation> SendAsync(double latitude, double longitude, CancellationToken cancellationToken)
    {
        try
        {
            using var response = await http.PostAsJsonAsync("/locations/validate", new { latitude, longitude }, cancellationToken);
            if (response.StatusCode == HttpStatusCode.BadRequest)
                return new(TerritoryOutcome.InvalidCoordinates);
            if (response.StatusCode is not (HttpStatusCode.OK or HttpStatusCode.Conflict))
                return new(TerritoryOutcome.Unavailable);

            var body = await response.Content.ReadFromJsonAsync<LocationResponse>(cancellationToken);
            if (response.StatusCode == HttpStatusCode.Conflict)
                return body is { Reason: "ambiguous_territory", MatchType: "boundary" or "interior" }
                    ? new(TerritoryOutcome.AmbiguousTerritory, MatchType: body.MatchType)
                    : new(TerritoryOutcome.Unavailable);

            return body switch
            {
                { Valid: true, Reason: "inside", Municipality.Id: var id } when id != Guid.Empty =>
                    new(TerritoryOutcome.Inside, id),
                { Valid: true, Reason: "boundary", Municipality.Id: var id } when id != Guid.Empty =>
                    new(TerritoryOutcome.Boundary, id),
                { Valid: false, Reason: "outside_coverage" } => new(TerritoryOutcome.OutsideCoverage),
                { Valid: false, Reason: "inactive_municipality" } => new(TerritoryOutcome.InactiveMunicipality),
                _ => new(TerritoryOutcome.Unavailable)
            };
        }
        catch (HttpRequestException) { return new(TerritoryOutcome.Unavailable); }
        catch (JsonException) { return new(TerritoryOutcome.Unavailable); }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return new(TerritoryOutcome.Unavailable);
        }
    }

    private sealed record Municipality(Guid Id);
    private sealed record LocationResponse(bool? Valid, string? Reason, Municipality? Municipality, string? MatchType);
}
