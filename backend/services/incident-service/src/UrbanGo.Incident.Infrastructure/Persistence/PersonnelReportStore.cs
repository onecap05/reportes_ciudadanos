using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Infrastructure.Persistence;

public sealed record PersonnelOrder(
    Guid Id, Guid IncidentId, string? Folio, string? Title, WorkOrderStatus Status, int Progress,
    DateTimeOffset AssignedAt, DateTimeOffset? StartedAt, DateTimeOffset? FinishedAt, Guid? CrewId, string? CrewName,
    DateTimeOffset? WorkerAssignedAt, int EmployeeActions, RepairEvidence? Evidence);

public sealed record RepairEvidence(Guid Id, Guid? ActorId, DateTimeOffset? OccurredAt);
public sealed record PersonnelTotals(int Orders, int Assigned, int InProgress, int Completed, int Cancelled, int EmployeeActions);
public sealed record PersonnelReport(PersonnelTotals Totals, PersonnelOrder[] Orders, WorkOrderActivity[] Activity, int? NextOffset);

public sealed class PersonnelReportStore(IncidentDbContext db)
{
    public Task<Guid[]> HistoricalWorkersAsync(Guid municipality, CancellationToken ct) => HistoricalWorkers(municipality).ToArrayAsync(ct);

    public Task<bool> KnowsWorkerAsync(Guid municipality, Guid worker, CancellationToken ct) =>
        HistoricalWorkers(municipality).AnyAsync(id => id == worker, ct);

    private IQueryable<Guid> HistoricalWorkers(Guid municipality)
    {
        var orders = db.WorkOrders.Where(order => order.MunicipalityId == municipality);
        var activity = db.WorkOrderActivity.Where(row => orders.Any(order => order.Id == row.OrderId));
        return orders.Select(order => order.WorkerId)
            .Union(orders.Where(order => order.ResolutionPhotoActor.HasValue).Select(order => order.ResolutionPhotoActor!.Value))
            .Union(activity.Where(row => row.ResponsibleId.HasValue).Select(row => row.ResponsibleId!.Value))
            .Union(activity.Where(row => row.Action == WorkOrderAction.Started || row.Action == WorkOrderAction.Progress ||
                row.Action == WorkOrderAction.Completed).Select(row => row.ActorId));
    }

    public async Task<PersonnelReport> ReadAsync(Guid municipality, Guid worker, DateTimeOffset from, DateTimeOffset until,
        WorkOrderStatus? status, int offset, int limit, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var activity = db.WorkOrderActivity.AsNoTracking();
        var assignments = activity.Where(row => row.Action == WorkOrderAction.Assigned || row.Action == WorkOrderAction.Reassigned);
        var operations = activity.Where(row => row.OccurredAt >= from && row.OccurredAt < until && row.ActorId == worker &&
            (row.Action == WorkOrderAction.Started || row.Action == WorkOrderAction.Progress || row.Action == WorkOrderAction.Completed));

        var matching = db.WorkOrders.AsNoTracking().Where(order => order.MunicipalityId == municipality)
            .Where(order => status == null || order.Status == status)
            .Select(order => new
            {
                Order = order,
                // A later assignment ends the previous interval. Legacy rows without a
                // reassignment can still use the original assignee and assignment date.
                WorkerAssignedAt = order.AssignedAt < until &&
                    ((order.Status != WorkOrderStatus.Completed && order.Status != WorkOrderStatus.Cancelled) || order.UpdatedAt >= from)
                    ? assignments.Where(row => row.OrderId == order.Id && row.ResponsibleId == worker && row.OccurredAt < until &&
                            !assignments.Any(next => next.OrderId == order.Id && next.Revision > row.Revision && next.OccurredAt <= from))
                        .Max(row => (DateTimeOffset?)row.OccurredAt) ??
                        (order.WorkerId == worker && !assignments.Any(row => row.OrderId == order.Id && row.Action == WorkOrderAction.Reassigned)
                            ? (DateTimeOffset?)order.AssignedAt : null)
                    : null,
                Actions = operations.Count(row => row.OrderId == order.Id),
                PhotoAction = order.ResolutionPhotoActor == worker && order.ResolutionPhotoAt >= from && order.ResolutionPhotoAt < until
            })
            .Where(row => row.WorkerAssignedAt != null || operations.Any(eventRow => eventRow.OrderId == row.Order.Id) || row.PhotoAction);

        var groups = await matching.GroupBy(row => row.Order.Status)
                .Select(group => new { Status = group.Key, Count = group.Count(), Actions = group.Sum(row => row.Actions + (row.PhotoAction ? 1 : 0)) })
                .ToArrayAsync(ct);
        var totals = new PersonnelTotals(groups.Sum(row => row.Count), Count(WorkOrderStatus.Assigned), Count(WorkOrderStatus.InProgress),
            Count(WorkOrderStatus.Completed), Count(WorkOrderStatus.Cancelled), groups.Sum(row => row.Actions));
        var rows = await matching.OrderByDescending(row => row.Order.AssignedAt).ThenBy(row => row.Order.Id)
            .Skip(offset).Take(limit + 1)
            .Select(row => new PersonnelOrder(row.Order.Id, row.Order.IncidentId,
                db.Reports.Where(report => report.IncidentId == row.Order.IncidentId).OrderBy(report => report.CreatedAt)
                    .ThenBy(report => report.Id).Select(report => report.Folio).FirstOrDefault(),
                db.Reports.Where(report => report.IncidentId == row.Order.IncidentId).OrderBy(report => report.CreatedAt)
                    .ThenBy(report => report.Id).Select(report => report.Title).FirstOrDefault(),
                row.Order.Status, row.Order.Progress, row.Order.AssignedAt, row.Order.StartedAt, row.Order.FinishedAt, row.Order.CrewId,
                db.Set<Crew>().Where(crew => crew.Id == row.Order.CrewId && crew.MunicipalityId == municipality).Select(crew => crew.Name).FirstOrDefault(),
                row.WorkerAssignedAt, row.Actions + (row.PhotoAction ? 1 : 0),
                row.Order.ResolutionPhotoId.HasValue ? new RepairEvidence(row.Order.ResolutionPhotoId.Value,
                    row.Order.ResolutionPhotoActor, row.Order.ResolutionPhotoAt) : null))
            .ToArrayAsync(ct);
        var orders = rows.Take(limit).ToArray();
        var ids = orders.Select(row => row.Id).ToArray();
        var events = ids.Length == 0 ? [] : await activity.Where(row => ids.Contains(row.OrderId) && row.OccurredAt >= from && row.OccurredAt < until)
            .OrderBy(row => row.Revision).ToArrayAsync(ct);
        await transaction.CommitAsync(ct);
        return new(totals, orders, events, rows.Length > limit ? offset + limit : null);

        int Count(WorkOrderStatus value) => groups.SingleOrDefault(row => row.Status == value)?.Count ?? 0;
    }
}
