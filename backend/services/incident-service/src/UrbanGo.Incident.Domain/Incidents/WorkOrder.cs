namespace UrbanGo.Incident.Domain.Incidents;

public enum WorkOrderStatus { Assigned, InProgress, Completed, Cancelled }
public enum WorkOrderAction { Assigned, Started, Progress, Completed, Cancelled }

public sealed class WorkflowConflict(string message) : InvalidOperationException(message)
{
    internal static WorkflowConflict InvalidTransition() => new("La operación no está permitida en el estado actual.");
}

public sealed class WorkOrder
{
    public const int MaxObservationLength = 1000;
    private readonly List<WorkOrderActivity> _activity = [];

    private WorkOrder() { }

    public WorkOrder(Guid id, Incident incident, Guid workerId, Guid assignedBy, DateTimeOffset assignedAt, string? observation)
    {
        Id = IncidentData.RequiredId(id, nameof(id));
        IncidentId = incident.Id;
        MunicipalityId = incident.MunicipalityId;
        WorkerId = IncidentData.RequiredId(workerId, nameof(workerId));
        AssignedBy = IncidentData.RequiredId(assignedBy, nameof(assignedBy));
        AssignedAt = IncidentData.RequiredUtc(assignedAt, nameof(assignedAt));
        if (AssignedAt < incident.UpdatedAt) AssignedAt = incident.UpdatedAt;
        Status = WorkOrderStatus.Assigned;
        Record(WorkOrderAction.Assigned, AssignedBy, AssignedAt, 0, observation);
    }

    public Guid Id { get; private set; }
    public Guid IncidentId { get; private set; }
    public Guid MunicipalityId { get; private set; }
    public Guid WorkerId { get; private set; }
    public Guid AssignedBy { get; private set; }
    public DateTimeOffset AssignedAt { get; private set; }
    public DateTimeOffset? StartedAt { get; private set; }
    public DateTimeOffset? FinishedAt { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }
    public WorkOrderStatus Status { get; private set; }
    public int Progress { get; private set; }
    public long Revision { get; private set; }
    public IReadOnlyList<WorkOrderActivity> Activity => _activity.AsReadOnly();

    public void Start(Guid actor, DateTimeOffset at, string? observation, Guid? activityId = null)
    {
        EnsureWorker(actor, WorkOrderStatus.Assigned);
        Record(WorkOrderAction.Started, actor, at, 0, observation, activityId);
        StartedAt = UpdatedAt;
        Status = WorkOrderStatus.InProgress;
    }

    public void UpdateProgress(Guid actor, DateTimeOffset at, int progress, string? observation, Guid? activityId = null)
    {
        EnsureWorker(actor, WorkOrderStatus.InProgress);
        if (progress < Progress) throw new WorkflowConflict("El avance no puede retroceder.");
        if (progress is < 0 or > 99) throw new ArgumentOutOfRangeException(nameof(progress));
        Record(WorkOrderAction.Progress, actor, at, progress, observation, activityId);
    }

    public void Complete(Guid actor, DateTimeOffset at, string? observation, Guid? activityId = null)
    {
        EnsureWorker(actor, WorkOrderStatus.InProgress);
        Record(WorkOrderAction.Completed, actor, at, 100, observation, activityId);
        FinishedAt = UpdatedAt;
        Status = WorkOrderStatus.Completed;
    }

    internal void Cancel(Guid actor, DateTimeOffset at, string reason)
    {
        if (Status is not (WorkOrderStatus.Assigned or WorkOrderStatus.InProgress))
            throw WorkflowConflict.InvalidTransition();
        Record(WorkOrderAction.Cancelled, actor, at, Progress, reason);
        Status = WorkOrderStatus.Cancelled;
    }

    private void EnsureWorker(Guid actor, WorkOrderStatus status)
    {
        if (actor != WorkerId) throw new WorkflowConflict("La orden pertenece a otro trabajador.");
        if (Status != status) throw WorkflowConflict.InvalidTransition();
    }

    private void Record(WorkOrderAction action, Guid actor, DateTimeOffset at, int progress, string? observation, Guid? activityId = null)
    {
        var timestamp = IncidentData.RequiredUtc(at, nameof(at));
        if (timestamp < UpdatedAt) timestamp = UpdatedAt;
        var revision = checked(Revision + 1);
        var entry = new WorkOrderActivity(activityId ?? Guid.NewGuid(), Id, revision, action, IncidentData.RequiredId(actor, nameof(actor)),
            timestamp, progress, ValidateObservation(observation));
        _activity.Add(entry);
        Revision = revision;
        Progress = progress;
        UpdatedAt = timestamp;
    }

    internal static string? ValidateObservation(string? observation)
    {
        if (observation?.Length > MaxObservationLength)
            throw new ArgumentException("La observación es demasiado larga.", nameof(observation));
        return string.IsNullOrWhiteSpace(observation) ? null : observation.Trim();
    }
}

public sealed class WorkOrderActivity
{
    private WorkOrderActivity() { }

    internal WorkOrderActivity(Guid id, Guid orderId, long revision, WorkOrderAction action, Guid actorId,
        DateTimeOffset occurredAt, int progress, string? observation)
    {
        Id = id;
        OrderId = orderId;
        Revision = revision;
        Action = action;
        ActorId = actorId;
        OccurredAt = occurredAt;
        Progress = progress;
        Observation = observation;
    }

    public Guid Id { get; private set; }
    public Guid OrderId { get; private set; }
    public long Revision { get; private set; }
    public WorkOrderAction Action { get; private set; }
    public Guid ActorId { get; private set; }
    public DateTimeOffset OccurredAt { get; private set; }
    public int Progress { get; private set; }
    public string? Observation { get; private set; }
}
