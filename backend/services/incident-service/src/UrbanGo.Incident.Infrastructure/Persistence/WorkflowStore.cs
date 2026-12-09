using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class WorkflowStore(IncidentDbContext db) : IWorkflowStore
{
    private static readonly Expression<Func<IncidentAggregate, IncidentSummary>> IncidentView =
        row => new(row.Id, row.MunicipalityId, row.CategoryCode, row.Latitude, row.Longitude,
            row.Status, row.CreatedAt, row.UpdatedAt, row.Revision,
            row.Reports.OrderBy(report => report.CreatedAt).ThenBy(report => report.Id)
                .Select(report => new ReportHeading(report.Folio, report.Title, report.Address)).FirstOrDefault());

    private static readonly Expression<Func<WorkOrder, OrderSummary>> OrderView =
        row => new(row.Id, row.IncidentId, row.MunicipalityId, row.WorkerId, row.AssignedBy,
            row.Status, row.Progress, row.AssignedAt, row.StartedAt, row.FinishedAt, row.UpdatedAt, row.Revision, row.CrewId, row.ResolutionPhotoId, row.ResolutionPhotoActor, row.ResolutionPhotoAt, row.ResolutionPhotoRevision);

    public async Task<MunicipalOverview> OverviewAsync(Guid municipality, DateTimeOffset now, CancellationToken ct)
    {
        now = now.ToUniversalTime();
        var incidents = Incidents(municipality).AsNoTracking();
        var breakdown = await incidents.GroupBy(row => new { row.Status, row.CategoryCode })
            .Select(group => new { group.Key, Count = group.Count() }).ToArrayAsync(ct);
        var cutoff = new DateTimeOffset(now.UtcDateTime.Date.AddDays(-29), TimeSpan.Zero);
        var daily = await db.Database.SqlQuery<DailyIncidentCount>($"""
            SELECT date_trunc('day', "CreatedAt", 'UTC') AS "Day", count(*)::integer AS "Count"
            FROM incidents
            WHERE "MunicipalityId" = {municipality} AND "CreatedAt" >= {cutoff} AND "CreatedAt" <= {now}
            GROUP BY 1
            ORDER BY 1
            """).ToArrayAsync(ct);
        var orders = await db.WorkOrders.AsNoTracking().Where(row => row.MunicipalityId == municipality)
            .GroupBy(row => new { row.WorkerId, row.Status })
            .Select(group => new { group.Key, Count = group.Count() }).ToArrayAsync(ct);
        return new(
            breakdown.GroupBy(row => row.Key.Status).Select(group => new CountByKey(group.Key.ToString(), group.Sum(row => row.Count))).ToArray(),
            breakdown.GroupBy(row => row.Key.CategoryCode).Select(group => new CountByKey(group.Key, group.Sum(row => row.Count))).ToArray(),
            daily,
            orders.GroupBy(row => row.Key.Status).Select(group => new CountByKey(group.Key.ToString(), group.Sum(row => row.Count))).ToArray(),
            orders.GroupBy(row => row.Key.WorkerId).Select(group => new WorkerOrderCounts(group.Key,
                group.Select(row => new CountByKey(row.Key.Status.ToString(), row.Count)).ToArray())).ToArray());
    }

    public Task<Page<IncidentSummary>> ListIncidentsAsync(Guid municipality, IncidentFilter filter, CancellationToken ct)
    {
        var query = Incidents(municipality).AsNoTracking();
        if (filter.Status is { } status) query = query.Where(row => row.Status == status);
        if (filter.CategoryCode is { } category) query = query.Where(row => row.CategoryCode == category);
        if (filter.From is { } from) query = query.Where(row => row.CreatedAt >= from);
        if (filter.To is { } to) query = query.Where(row => row.CreatedAt < to);
        if (filter.Folio is { } folio) query = query.Where(row => row.Reports.Any(report => report.Folio == folio));
        var sorted = filter.Ascending
            ? query.OrderBy(row => row.CreatedAt).ThenBy(row => row.Id)
            : query.OrderByDescending(row => row.CreatedAt).ThenByDescending(row => row.Id);
        return PaginateAsync(sorted.Select(IncidentView), filter.Page, ct);
    }

    public Task<IncidentSummary?> FindIncidentAsync(Guid municipality, Guid id, CancellationToken ct) =>
        Incidents(municipality).AsNoTracking().Where(row => row.Id == id).Select(IncidentView).SingleOrDefaultAsync(ct);

    public async Task<Page<AssociatedReport>?> ListReportsAsync(Guid municipality, Guid id, PageRequest page, CancellationToken ct)
    {
        if (!await Incidents(municipality).AnyAsync(row => row.Id == id, ct)) return null;
        var query = db.Reports.AsNoTracking().Where(row => row.IncidentId == id)
            .OrderByDescending(row => row.CreatedAt).ThenByDescending(row => row.Id)
            .Select(row => new AssociatedReport(row.Id, row.Folio, row.Title, row.Description, row.CreatedAt));
        return await PaginateAsync(query, page, ct);
    }

    public async Task<Page<IncidentStatusHistory>?> ListHistoryAsync(Guid municipality, Guid id, PageRequest page, CancellationToken ct)
    {
        if (!await Incidents(municipality).AnyAsync(row => row.Id == id, ct)) return null;
        return await PaginateAsync(db.StatusHistory.AsNoTracking().Where(row => row.IncidentId == id)
            .OrderBy(row => row.OccurredAt).ThenBy(row => row.IncidentRevision ?? 0).ThenBy(row => row.Id), page, ct);
    }

    public Task<Page<OrderSummary>> ListOrdersAsync(WorkScope scope, OrderFilter filter, CancellationToken ct)
    {
        var query = Orders(scope).AsNoTracking();
        if (scope.WorkerId.HasValue)
            query = filter.History
                ? query.Where(row => row.Status == WorkOrderStatus.Completed || row.Status == WorkOrderStatus.Cancelled)
                : query.Where(row => row.Status == WorkOrderStatus.Assigned || row.Status == WorkOrderStatus.InProgress);
        if (filter.Status is { } status) query = query.Where(row => row.Status == status);

        var sorted = filter.History
            ? query.OrderByDescending(row => row.UpdatedAt).ThenByDescending(row => row.Id)
            : query.OrderByDescending(row => row.AssignedAt).ThenByDescending(row => row.Id);
        return PaginateAsync(sorted.Select(OrderView), filter.Page, ct);
    }

    public async Task<OrderDetails?> FindOrderAsync(WorkScope scope, Guid id, CancellationToken ct)
    {
        var order = await Orders(scope).AsNoTracking().Where(row => row.Id == id).Select(OrderView).SingleOrDefaultAsync(ct);
        if (order is null) return null;
        var incident = await FindIncidentAsync(scope.MunicipalityId, order.IncidentId, ct);
        if (incident is null) return null;
        var problem = await db.Reports.AsNoTracking().Where(row => row.IncidentId == order.IncidentId)
                .OrderBy(row => row.CreatedAt).ThenBy(row => row.Id)
                .Select(row => new WorkProblem(row.Description, row.Address)).FirstOrDefaultAsync(ct);
        var observation = await db.WorkOrderActivity.AsNoTracking().Where(row => row.OrderId == id && row.Revision <= order.Revision
                && row.Observation != null).OrderByDescending(row => row.Revision).Select(row => row.Observation).FirstOrDefaultAsync(ct);
        return new(order, incident, problem, observation);
    }

    public async Task<Page<WorkOrderActivity>?> ListActivityAsync(WorkScope scope, Guid id, PageRequest page, CancellationToken ct)
    {
        if (!await Orders(scope).AnyAsync(row => row.Id == id, ct)) return null;
        return await PaginateAsync(db.WorkOrderActivity.AsNoTracking().Where(row => row.OrderId == id)
            .OrderBy(row => row.Revision), page, ct);
    }

    public Task<IncidentAggregate?> LoadIncidentAsync(Guid municipality, Guid id, CancellationToken ct) =>
        Incidents(municipality).SingleOrDefaultAsync(row => row.Id == id, ct);

    public Task<WorkOrder?> LoadOrderAsync(WorkScope scope, Guid id, CancellationToken ct) =>
        Orders(scope).SingleOrDefaultAsync(row => row.Id == id, ct);

    public Task<WorkOrderActivity?> FindActivityAsync(Guid orderId, Guid activityId, CancellationToken ct) =>
        db.WorkOrderActivity.AsNoTracking().SingleOrDefaultAsync(row => row.OrderId == orderId && row.Id == activityId, ct);

    public Task<WorkOrder?> LoadOrderForIncidentAsync(Guid municipality, Guid incidentId, CancellationToken ct) =>
        db.WorkOrders.SingleOrDefaultAsync(row => row.MunicipalityId == municipality && row.IncidentId == incidentId, ct);

    public Task<Guid[]> FindAuthorsAsync(Guid incidentId, CancellationToken ct) =>
        db.Reports.Where(row => row.IncidentId == incidentId).Select(row => row.CitizenId).Distinct().Order().ToArrayAsync(ct);

    public void Add(WorkOrder order) => db.WorkOrders.Add(order);
    public void Add(IncidentStatusHistory change) => db.StatusHistory.Add(change);

    public async Task SaveAsync(CancellationToken ct)
    {
        try { await IncidentWriteTransaction.SaveAsync(db, ct); }
        catch (DbUpdateConcurrencyException)
        {
            throw new WorkflowConflict("El recurso cambió. Consulta la revisión vigente.");
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: WorkOrderConfiguration.UniqueIncidentOrder
                or "PK_work_order_activity" or "IX_work_order_activity_OrderId_Revision"
                or "IX_incident_status_history_IncidentId_IncidentRevision" })
        {
            throw new WorkflowConflict("El recurso cambió. Consulta la revisión vigente.");
        }
    }

    private IQueryable<IncidentAggregate> Incidents(Guid municipality) =>
        db.Incidents.Where(row => row.MunicipalityId == municipality);

    internal static IQueryable<WorkOrder> ScopedOrders(IncidentDbContext db, WorkScope scope) =>
        db.WorkOrders.Where(row => row.MunicipalityId == scope.MunicipalityId &&
            (!scope.WorkerId.HasValue || (row.CrewId == null && row.WorkerId == scope.WorkerId.Value) ||
             (row.CrewId != null && db.Set<Crew>().Any(crew => crew.Id == row.CrewId &&
                 crew.MunicipalityId == scope.MunicipalityId && crew.IsActive &&
                 crew.Members.Any(member => member.WorkerId == scope.WorkerId.Value)))));

    private IQueryable<WorkOrder> Orders(WorkScope scope) => ScopedOrders(db, scope);

    internal static async Task<Page<T>> PaginateAsync<T>(IQueryable<T> query, PageRequest page, CancellationToken ct)
    {
        var rows = await query.Skip(page.Offset).Take(page.Limit + 1).ToListAsync(ct);
        var next = page.Offset + page.Limit;
        if (rows.Count <= page.Limit) return new(rows, null);
        rows.RemoveAt(page.Limit);
        return new(rows, next <= PageRequest.MaxOffset ? next : null);
    }
}
