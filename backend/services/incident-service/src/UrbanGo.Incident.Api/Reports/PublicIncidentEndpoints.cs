using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Api.Reports;

internal static class PublicIncidentEndpoints
{
    private const int MaximumIds = 100;

    public static void MapPublicIncidents(this WebApplication app)
    {
        var incidents = app.MapGroup("/public/incidents");
        incidents.MapGet("", MapDetailsAsync);
        incidents.MapGet("/{id:guid}", DetailAsync);
    }

    private static async Task<IResult> MapDetailsAsync(HttpRequest request, IReportRepository reports,
        CancellationToken cancellationToken)
    {
        request.HttpContext.Response.Headers.CacheControl = "no-store";
        if (!request.Query.TryGetValue("ids", out var values) || values.Count != 1)
            return InvalidIds();

        var rawIds = values[0]!.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (rawIds.Length is 0 or > MaximumIds)
            return InvalidIds();
        var ids = new HashSet<Guid>();
        foreach (var raw in rawIds)
        {
            if (!Guid.TryParse(raw, out var id) || id == Guid.Empty)
                return InvalidIds();
            ids.Add(id);
        }

        return Results.Ok(await reports.PublicDetailsAsync(ids.ToArray(), cancellationToken));
    }

    private static async Task<IResult> DetailAsync(Guid id, HttpRequest request, IReportRepository reports,
        CancellationToken cancellationToken)
    {
        request.HttpContext.Response.Headers.CacheControl = "no-store";
        var result = await reports.PublicDetailsAsync([id], cancellationToken);
        return result.Count == 0 ? Results.NotFound() : Results.Ok(result[0]);
    }

    private static IResult InvalidIds() => Results.ValidationProblem(new Dictionary<string, string[]>
    {
        ["ids"] = [$"Envía entre 1 y {MaximumIds} UUID de incidente válidos."]
    });
}
