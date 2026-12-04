using System.Globalization;
using System.Text.Json;
using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Api.Reports;

internal static class ReportEndpoints
{
    public static void MapCitizenReports(this WebApplication app)
    {
        var reports = app.MapGroup("/reports").AddEndpointFilter<VerifiedCitizenFilter>();
        reports.MapPost("", CreateAsync);
        reports.MapGet("", ListAsync);
        reports.MapGet("/{id:guid}", FindAsync);
    }

    private static async Task<IResult> CreateAsync(HttpContext context, CitizenReports reports, CancellationToken cancellationToken)
    {
        var request = context.Request;
        if (!request.HasJsonContentType())
            return Results.Problem(statusCode: 415, title: "Envía el reporte como application/json.");

        ReportInput? input;
        try
        {
            input = await request.ReadFromJsonAsync<ReportInput>(cancellationToken);
        }
        catch (JsonException) { return InvalidBody(); }
        catch (BadHttpRequestException exception) when (exception.StatusCode == 400) { return InvalidBody(); }
        catch (InvalidOperationException exception) when (exception.InnerException is ArgumentException or NotSupportedException)
        {
            return InvalidBody();
        }

        if (input is null)
            return InvalidBody();

        var result = await reports.RegisterAsync(CitizenId(context), input, cancellationToken);
        if (result.Errors is { } errors)
            return Results.ValidationProblem(errors);
        if (result.Rejection is { } rejection)
            return TerritorialProblem(rejection);

        var report = result.Report!;
        return Results.Created($"/api/incidents/reports/{report.Id:D}", report);
    }

    private static async Task<IResult> ListAsync(HttpContext context, CitizenReports reports, CancellationToken cancellationToken)
    {
        var errors = new Dictionary<string, string[]>();
        var limit = ReadPageParameter(context.Request.Query, "limit", CitizenReports.DefaultLimit, 1, CitizenReports.MaxLimit, errors);
        var offset = ReadPageParameter(context.Request.Query, "offset", 0, 0, CitizenReports.MaxOffset, errors);
        if (errors.Count != 0)
            return Results.ValidationProblem(errors);

        return Results.Ok(await reports.ListAsync(CitizenId(context), offset, limit, cancellationToken));
    }

    private static async Task<IResult> FindAsync(Guid id, HttpContext context, CitizenReports reports, CancellationToken cancellationToken)
    {
        var result = await reports.FindAsync(CitizenId(context), id, cancellationToken);
        return result is null
            ? Results.Problem(statusCode: 404, title: "Reporte no encontrado.")
            : Results.Ok(result);
    }

    private static Guid CitizenId(HttpContext context) => context.Features.Get<VerifiedCitizen>()!.Id;

    private static IResult InvalidBody() => Results.ValidationProblem(new Dictionary<string, string[]>
    {
        ["body"] = ["Envía solo title, description, categoryCode, latitude y longitude. Las coordenadas deben ser números JSON."]
    });

    private static int ReadPageParameter(IQueryCollection query, string name, int fallback, int min, int max,
        Dictionary<string, string[]> errors)
    {
        if (!query.TryGetValue(name, out var raw))
            return fallback;
        if (raw.Count == 1 && int.TryParse(raw[0], NumberStyles.None, CultureInfo.InvariantCulture, out var value) &&
            value >= min && value <= max)
            return value;

        errors[name] = [$"Envía un entero entre {min} y {max}."];
        return fallback;
    }

    private static IResult TerritorialProblem(TerritoryValidation validation)
    {
        var (status, reason, title) = validation.Outcome switch
        {
            TerritoryOutcome.OutsideCoverage => (422, "outside_coverage", "La ubicación está fuera de la cobertura municipal."),
            TerritoryOutcome.InactiveMunicipality => (422, "inactive_municipality", "El municipio de la ubicación está inactivo."),
            TerritoryOutcome.AmbiguousTerritory => (409, "ambiguous_territory", "Selecciona una ubicación con municipio inequívoco."),
            TerritoryOutcome.InvalidCoordinates => (400, "invalid_coordinates", "Geospatial rechazó las coordenadas."),
            _ => (503, "geospatial_unavailable", "La ubicación no se pudo validar. Inténtalo de nuevo.")
        };
        var extensions = new Dictionary<string, object?> { ["reason"] = reason };
        if (validation.MatchType is { } matchType)
            extensions["matchType"] = matchType;
        return Results.Problem(statusCode: status, title: title, extensions: extensions);
    }
}
