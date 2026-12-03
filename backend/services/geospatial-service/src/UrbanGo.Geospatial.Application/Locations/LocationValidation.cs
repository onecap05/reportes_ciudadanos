using UrbanGo.Geospatial.Application.Municipalities;
using UrbanGo.Geospatial.Domain.Locations;

namespace UrbanGo.Geospatial.Application.Locations;

public sealed record TerritorialMatch(MunicipalitySummary Municipality, bool IsInterior);

public enum LocationOutcome
{
    Inside,
    Boundary,
    OutsideCoverage,
    InactiveMunicipality,
    AmbiguousTerritory
}

public sealed record LocationValidationResult(LocationOutcome Outcome, MunicipalitySummary? Municipality = null,
    bool OnBoundary = false);

public sealed class LocationValidation(IMunicipalityRepository repository)
{
    public async Task<LocationValidationResult> ValidateAsync(GeographicCoordinates coordinates,
        CancellationToken cancellationToken)
    {
        var matches = await repository.FindTerritorialMatchesAsync(coordinates, cancellationToken);
        if (matches.Count == 0)
            return new(LocationOutcome.OutsideCoverage);

        // The repository returns up to two covering municipalities, with interiors first.
        var first = matches[0];
        var onBoundary = !first.IsInterior;
        if (matches.Count > 1 && matches[1].IsInterior == first.IsInterior)
            return new(LocationOutcome.AmbiguousTerritory, OnBoundary: onBoundary);

        if (!first.Municipality.IsActive)
            return new(LocationOutcome.InactiveMunicipality, first.Municipality, onBoundary);

        return new(onBoundary ? LocationOutcome.Boundary : LocationOutcome.Inside, first.Municipality, onBoundary);
    }
}
