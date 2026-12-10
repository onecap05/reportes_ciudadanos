using System.Globalization;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Persistence;
using static UrbanGo.Incident.Api.Management.MunicipalAuthorization;

namespace UrbanGo.Incident.Api.Management;

internal static class PersonnelReportEndpoints
{
    private static readonly TimeZoneInfo Zone = TimeZoneInfo.FindSystemTimeZoneById("America/Mexico_City");

    public static void MapPersonnelReports(this RouteGroupBuilder municipal)
    {
        var reports = municipal.MapGroup("/personnel-reports");
        reports.MapGet("/workers", WorkersAsync);
        reports.MapGet("/{workerId:guid}", ReportAsync);
    }

    private static async Task<IResult> WorkersAsync(HttpContext http, IdentitySessionClient identity, PersonnelReportStore store,
        int? offset, int? limit, CancellationToken ct)
    {
        if (!ValidPage(offset, limit)) return InvalidPage();
        var municipality = Actor(http).MunicipalityId;
        var (outcome, staff) = await identity.ReadStaffAsync(http.Request.Headers.Authorization.ToString(), municipality, ct);
        if (outcome != SessionOutcome.Authenticated) return Rejected(http, outcome);
        var members = staff.Where(row => row.Role == "worker").ToDictionary(row => row.UserId);
        var historical = await store.HistoricalWorkersAsync(municipality, ct);
        var pageSize = limit ?? 50;
        var start = offset ?? 0;
        var items = members.Keys.Union(historical).Select(id => members.TryGetValue(id, out var member)
                ? new Worker(id, member.DisplayName, member.IsSuspended ? "suspended" : "active")
                : new Worker(id, null, "historical"))
            .OrderBy(row => row.Name is null).ThenBy(row => row.Name, StringComparer.OrdinalIgnoreCase).ThenBy(row => row.Id)
            .Skip(start).Take(pageSize + 1).ToArray();
        return Results.Ok(new { Items = items.Take(pageSize), NextOffset = items.Length > pageSize ? (int?)(start + pageSize) : null });
    }

    private static async Task<IResult> ReportAsync(Guid workerId, string? from, string? to, string? status, int? offset, int? limit,
        HttpContext http, IdentitySessionClient identity, PersonnelReportStore store, CancellationToken ct)
    {
        if (!ValidPage(offset, limit)) return InvalidPage();
        if (!DateOnly.TryParseExact(from, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var first) ||
            !DateOnly.TryParseExact(to, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var last) ||
            first.Year < 1900 || last.Year > 9998 || last < first)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["period"] = ["Indica un periodo válido."] });

        WorkOrderStatus? selected = null;
        if (status is not null)
        {
            if (!Enum.GetNames<WorkOrderStatus>().Contains(status))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["status"] = ["Indica un estado válido."] });
            selected = Enum.Parse<WorkOrderStatus>(status);
        }

        var municipality = Actor(http).MunicipalityId;
        var (outcome, staff) = await identity.ReadStaffAsync(http.Request.Headers.Authorization.ToString(), municipality, ct);
        if (outcome != SessionOutcome.Authenticated) return Rejected(http, outcome);
        var member = staff.FirstOrDefault(row => row.UserId == workerId && row.Role == "worker");
        if (workerId == Guid.Empty || (member is null && !await store.KnowsWorkerAsync(municipality, workerId, ct)))
            return Results.NotFound();

        var report = await store.ReadAsync(municipality, workerId, Midnight(first), Midnight(last.AddDays(1)), selected,
            offset ?? 0, limit ?? 20, ct);
        var names = staff.Where(row => !string.IsNullOrWhiteSpace(row.DisplayName)).ToDictionary(row => row.UserId, row => row.DisplayName);
        var activity = report.Activity.ToLookup(row => row.OrderId);
        return Results.Ok(new
        {
            Worker = member is null ? new Worker(workerId, null, "historical") :
                new Worker(workerId, member.DisplayName, member.IsSuspended ? "suspended" : "active"),
            TimeZone = Zone.Id, report.Totals, report.NextOffset,
            Orders = report.Orders.Select(order => new
            {
                Order = order,
                Activity = activity[order.Id].Select(row => new
                {
                    row.Id, row.Action, row.ActorId, ActorName = names.GetValueOrDefault(row.ActorId),
                    row.OccurredAt, row.Progress, row.Observation, row.ResponsibleId, row.CrewId
                })
            })
        });
    }

    private static DateTimeOffset Midnight(DateOnly day) => TimeZoneInfo.ConvertTimeToUtc(day.ToDateTime(TimeOnly.MinValue), Zone);
    private static bool ValidPage(int? offset, int? limit) => (offset ?? 0) is >= 0 and <= int.MaxValue - 100 && (limit ?? 20) is > 0 and <= 100;
    private static IResult InvalidPage() => Results.ValidationProblem(new Dictionary<string, string[]> { ["page"] = ["Indica una página válida."] });
    private sealed record Worker(Guid Id, string? Name, string Status);
}
