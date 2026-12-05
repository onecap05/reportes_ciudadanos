namespace UrbanGo.Incident.Application.Reports;

public enum TerritoryOutcome
{
    Inside, Boundary, OutsideCoverage, InactiveMunicipality, AmbiguousTerritory, InvalidCoordinates, Unavailable
}

public sealed record TerritoryValidation(TerritoryOutcome Outcome, Guid? MunicipalityId = null, string? MatchType = null)
{
    public bool IsAccepted => (Outcome is TerritoryOutcome.Inside or TerritoryOutcome.Boundary)
        && MunicipalityId is { } municipalityId && municipalityId != Guid.Empty;
}

public interface ITerritoryValidator
{
    Task<TerritoryValidation> ValidateAsync(double latitude, double longitude, CancellationToken cancellationToken);
}
