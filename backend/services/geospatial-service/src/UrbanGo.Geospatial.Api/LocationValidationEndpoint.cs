using System.Text.Json;
using System.Text.Json.Serialization;
using UrbanGo.Geospatial.Application.Locations;
using UrbanGo.Geospatial.Domain.Locations;

namespace UrbanGo.Geospatial.Api;

internal static class LocationValidationEndpoint
{
    public static async Task<IResult> ValidateAsync(HttpRequest request, LocationValidation validation,
        CancellationToken cancellationToken)
    {
        if (!request.HasJsonContentType())
            return InvalidBody();

        LocationRequest? location;
        try
        {
            location = await request.ReadFromJsonAsync<LocationRequest>(cancellationToken);
        }
        catch (JsonException)
        {
            return InvalidBody();
        }
        catch (BadHttpRequestException exception) when (exception.StatusCode == StatusCodes.Status400BadRequest)
        {
            return InvalidBody();
        }
        catch (InvalidOperationException exception) when (exception.InnerException is ArgumentException or NotSupportedException)
        {
            // ASP.NET Core wraps unsupported request encodings while reading JSON.
            return InvalidBody();
        }

        if (location is null)
            return InvalidBody();

        var errors = new Dictionary<string, string[]>();
        if (!GeographicCoordinates.IsValidLatitude(location.Latitude))
            errors["latitude"] = ["La latitud es obligatoria y debe ser un número finito entre -90 y 90."];
        if (!GeographicCoordinates.IsValidLongitude(location.Longitude))
            errors["longitude"] = ["La longitud es obligatoria y debe ser un número finito entre -180 y 180."];
        if (errors.Count != 0)
            return Results.ValidationProblem(errors);

        var coordinates = new GeographicCoordinates(location.Latitude!.Value, location.Longitude!.Value);
        var result = await validation.ValidateAsync(coordinates, cancellationToken);
        return result.Outcome switch
        {
            LocationOutcome.Inside => Accepted("inside", result),
            LocationOutcome.Boundary => Accepted("boundary", result),
            LocationOutcome.OutsideCoverage => Results.Ok(new LocationResponse(false, "outside_coverage", null)),
            LocationOutcome.InactiveMunicipality => Results.Ok(new LocationResponse(false, "inactive_municipality",
                null, result.OnBoundary ? true : null)),
            LocationOutcome.AmbiguousTerritory => Results.Problem(
                statusCode: StatusCodes.Status409Conflict,
                title: "No se puede determinar un municipio inequívoco.",
                extensions: new Dictionary<string, object?>
                {
                    ["reason"] = "ambiguous_territory",
                    ["matchType"] = result.OnBoundary ? "boundary" : "interior"
                }),
            _ => throw new InvalidOperationException("Resultado territorial desconocido.")
        };
    }

    private static IResult Accepted(string reason, LocationValidationResult result)
    {
        var municipality = result.Municipality!;
        return Results.Ok(new LocationResponse(true, reason, new AssignedMunicipality(
            municipality.Id, municipality.Name, municipality.StateCode,
            municipality.StateCode + municipality.MunicipalityCode)));
    }

    private static IResult InvalidBody() => Results.ValidationProblem(new Dictionary<string, string[]>
    {
        ["body"] = ["Envía un objeto JSON con latitude y longitude como números."]
    });

    private sealed record LocationRequest(
        [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Latitude,
        [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Longitude);

    private sealed record AssignedMunicipality(Guid Id, string Name, string StateCode, string MunicipalityCode);

    private sealed record LocationResponse(bool Valid, string Reason, AssignedMunicipality? Municipality,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] bool? OnBoundary = null);
}
