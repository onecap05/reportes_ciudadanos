using System.Security.Cryptography;
using UrbanGo.Incident.Application.Messaging;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Application.Management;

public sealed record PageRequest(int Offset, int Limit)
{
    public const int MaxOffset = 100_000;
}
public sealed record Page<T>(IReadOnlyList<T> Items, int? NextOffset);
public sealed record IncidentFilter(IncidentStatus? Status, string? CategoryCode, DateTimeOffset? From,
    DateTimeOffset? To, string? Folio, bool Ascending, PageRequest Page);
public sealed record WorkScope(Guid MunicipalityId, Guid? WorkerId = null);
public sealed record OrderFilter(WorkOrderStatus? Status, bool History, PageRequest Page);
public sealed record ReportHeading(string Folio, string Title, ReportAddress? Address);
public sealed record IncidentSummary(Guid Id, Guid MunicipalityId, string CategoryCode, double Latitude, double Longitude,
    IncidentStatus Status, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt, long Revision, ReportHeading? Report = null);
public sealed record CountByKey(string Key, int Count);
public sealed record DailyIncidentCount(DateTime Day, int Count);
public sealed record WorkerOrderCounts(Guid WorkerId, IReadOnlyList<CountByKey> Statuses);
public sealed record MunicipalOverview(IReadOnlyList<CountByKey> Incidents, IReadOnlyList<CountByKey> Categories,
    IReadOnlyList<DailyIncidentCount> Daily, IReadOnlyList<CountByKey> Orders, IReadOnlyList<WorkerOrderCounts> Workers);
public sealed record AssociatedReport(Guid Id, string Folio, string Title, string Description, DateTimeOffset CreatedAt);
public sealed record OrderSummary(Guid Id, Guid IncidentId, Guid MunicipalityId, Guid WorkerId, Guid AssignedBy,
    WorkOrderStatus Status, int Progress, DateTimeOffset AssignedAt, DateTimeOffset? StartedAt, DateTimeOffset? FinishedAt,
    DateTimeOffset UpdatedAt, long Revision, Guid? CrewId = null, Guid? ResolutionPhotoId = null,
    Guid? ResolutionPhotoActor = null, DateTimeOffset? ResolutionPhotoAt = null, long? ResolutionPhotoRevision = null)
{
    public static OrderSummary From(WorkOrder order) => new(order.Id, order.IncidentId, order.MunicipalityId, order.WorkerId,
        order.AssignedBy, order.Status, order.Progress, order.AssignedAt, order.StartedAt, order.FinishedAt,
        order.UpdatedAt, order.Revision, order.CrewId, order.ResolutionPhotoId, order.ResolutionPhotoActor, order.ResolutionPhotoAt, order.ResolutionPhotoRevision);
}

public sealed record OrderDetails(OrderSummary Order, IncidentSummary Incident, WorkProblem? Problem = null,
    string? LatestObservation = null);
public sealed record WorkProblem(string Description, ReportAddress? Address);

public interface IWorkflowStore
{
    Task<MunicipalOverview> OverviewAsync(Guid municipality, DateTimeOffset now, CancellationToken ct);
    Task<Page<IncidentSummary>> ListIncidentsAsync(Guid municipality, IncidentFilter filter, CancellationToken ct);
    Task<IncidentSummary?> FindIncidentAsync(Guid municipality, Guid id, CancellationToken ct);
    Task<Page<AssociatedReport>?> ListReportsAsync(Guid municipality, Guid id, PageRequest page, CancellationToken ct);
    Task<Page<IncidentStatusHistory>?> ListHistoryAsync(Guid municipality, Guid id, PageRequest page, CancellationToken ct);
    Task<Page<OrderSummary>> ListOrdersAsync(WorkScope scope, OrderFilter filter, CancellationToken ct);
    Task<OrderDetails?> FindOrderAsync(WorkScope scope, Guid id, CancellationToken ct);
    Task<Page<WorkOrderActivity>?> ListActivityAsync(WorkScope scope, Guid id, PageRequest page, CancellationToken ct);
    Task<IncidentAggregate?> LoadIncidentAsync(Guid municipality, Guid id, CancellationToken ct);
    Task<WorkOrder?> LoadOrderAsync(WorkScope scope, Guid id, CancellationToken ct);
    Task<WorkOrderActivity?> FindActivityAsync(Guid orderId, Guid activityId, CancellationToken ct);
    Task<WorkOrder?> LoadOrderForIncidentAsync(Guid municipality, Guid incidentId, CancellationToken ct);
    Task<Guid[]> FindAuthorsAsync(Guid incidentId, CancellationToken ct);
    void Add(WorkOrder order);
    void Add(IncidentStatusHistory change);
    Task SaveAsync(CancellationToken ct);
}

public sealed class MunicipalWorkflow(IWorkflowStore store, TimeProvider clock, IncidentEvents events)
{
    public async Task<IncidentSummary?> ChangeStatusAsync(Guid municipality, Guid incidentId, Guid actor, long revision,
        IncidentStatus status, string? observation, CancellationToken ct)
    {
        var incident = await store.LoadIncidentAsync(municipality, incidentId, ct);
        if (incident is null) return null;
        ExpectRevision(revision, incident.Revision);
        var now = Now();
        var change = status switch
        {
            IncidentStatus.InReview => incident.Review(actor, now, observation),
            IncidentStatus.Rejected => incident.Reject(actor, now, observation),
            IncidentStatus.Cancelled => incident.Cancel(await store.LoadOrderForIncidentAsync(municipality, incidentId, ct),
                actor, now, observation),
            IncidentStatus.Resolved => incident.Resolve(
                await store.LoadOrderForIncidentAsync(municipality, incidentId, ct)
                    ?? throw new WorkflowConflict("El incidente requiere una orden terminada."), actor, now, observation),
            _ => throw new WorkflowConflict("El estado solicitado requiere una operación de asignación o de trabajo.")
        };
        store.Add(change);
        events.StatusChanged(incident, change, await store.FindAuthorsAsync(incidentId, ct));
        await store.SaveAsync(ct);
        return new(incident.Id, incident.MunicipalityId, incident.CategoryCode, incident.Latitude, incident.Longitude,
            incident.Status, incident.CreatedAt, incident.UpdatedAt, incident.Revision);
    }

    public async Task<OrderSummary?> AssignAsync(Guid municipality, Guid incidentId, Guid actor, Guid worker, long revision,
        string? observation, CancellationToken ct, Guid? crewId = null, Guid[]? recipients = null)
    {
        var incident = await store.LoadIncidentAsync(municipality, incidentId, ct);
        if (incident is null) return null;
        ExpectRevision(revision, incident.Revision);
        if (await store.LoadOrderForIncidentAsync(municipality, incidentId, ct) is not null)
            throw new WorkflowConflict("El incidente ya tiene una orden de trabajo.");

        var order = new WorkOrder(Guid.NewGuid(), incident, worker, actor, Now(), observation, crewId);
        var change = incident.Assign(order, observation);
        store.Add(change);
        store.Add(order);
        events.StatusChanged(incident, change, await store.FindAuthorsAsync(incidentId, ct), order, recipients);
        await store.SaveAsync(ct);
        return OrderSummary.From(order);
    }

    public async Task<OrderSummary?> ChangeOrderAsync(WorkScope scope, Guid id, Guid actor, long revision,
        WorkOrderAction action, int? progress, string? observation, CancellationToken ct, Guid? operationId = null)
    {
        if (scope.WorkerId != actor) throw new ArgumentException("La operación requiere al trabajador asignado.", nameof(actor));
        var order = await store.LoadOrderAsync(scope, id, ct);
        if (order is null) return null;
        Guid? activityId = operationId is { } key ? ActivityId(id, key) : null;
        async Task<OrderSummary?> ReplayAsync()
        {
            if (activityId is not { } eventId || await store.FindActivityAsync(id, eventId, ct) is not { } activity)
                return null;
            if (activity.ActorId != actor || activity.Revision - 1 != revision || activity.Action != action ||
                (action == WorkOrderAction.Progress && activity.Progress != progress) ||
                activity.Observation != (string.IsNullOrWhiteSpace(observation) ? null : observation.Trim()))
                throw new WorkflowConflict("La clave de operación ya se usó con otros datos.");
            return (await store.FindOrderAsync(scope, id, ct))?.Order;
        }
        if (await ReplayAsync() is { } replay) return replay;
        ExpectRevision(revision, order.Revision);
        var now = Now();
        switch (action)
        {
            case WorkOrderAction.Started:
                var incident = await store.LoadIncidentAsync(scope.MunicipalityId, order.IncidentId, ct);
                if (incident is null) return null;
                if (now < incident.UpdatedAt) now = incident.UpdatedAt;
                order.Start(actor, now, observation, activityId, order.CrewId.HasValue);
                var change = incident.Start(order, observation, actor);
                store.Add(change);
                events.StatusChanged(incident, change, await store.FindAuthorsAsync(incident.Id, ct));
                break;
            case WorkOrderAction.Progress:
                order.UpdateProgress(actor, now, progress ?? throw new ArgumentNullException(nameof(progress)), observation, activityId, order.CrewId.HasValue);
                break;
            case WorkOrderAction.Completed:
                if (order.ResolutionPhotoId is null || order.ResolutionPhotoRevision != order.Revision)
                    throw new WorkflowConflict("Adjunta la foto del trabajo terminado antes de finalizar.");
                order.Complete(actor, now, observation, activityId, order.CrewId.HasValue);
                break;
            default:
                throw new WorkflowConflict("Operación de orden no disponible.");
        }
        try { await store.SaveAsync(ct); }
        catch (WorkflowConflict) when (activityId.HasValue)
        {
            if (await ReplayAsync() is { } concurrentReplay) return concurrentReplay;
            throw;
        }
        return OrderSummary.From(order);
    }

    public async Task<OrderSummary?> ReassignAsync(Guid municipality, Guid id, Guid actor, Guid worker, Guid? crewId,
        long revision, string reason, CancellationToken ct, Guid[]? recipients = null)
    {
        var order = await store.LoadOrderAsync(new(municipality), id, ct);
        if (order is null) return null;
        ExpectRevision(revision, order.Revision);
        var incident = await store.LoadIncidentAsync(municipality, order.IncidentId, ct);
        if (incident is null) return null;
        var now = Now();
        order.Reassign(worker, crewId, actor, now, reason);
        incident.RecordAssignmentChange(now);
        events.Reassigned(incident, recipients ?? [worker]);
        await store.SaveAsync(ct);
        return OrderSummary.From(order);
    }

    private static Guid ActivityId(Guid orderId, Guid operationId)
    {
        Span<byte> source = stackalloc byte[32];
        orderId.TryWriteBytes(source[..16]);
        operationId.TryWriteBytes(source[16..]);
        return new Guid(SHA256.HashData(source).AsSpan(0, 16));
    }

    private DateTimeOffset Now()
    {
        var now = clock.GetUtcNow();
        return now.AddTicks(-(now.Ticks % TimeSpan.TicksPerMicrosecond));
    }

    private static void ExpectRevision(long expected, long actual)
    {
        if (expected != actual) throw new WorkflowConflict("El recurso cambió. Consulta la revisión vigente.");
    }
}
