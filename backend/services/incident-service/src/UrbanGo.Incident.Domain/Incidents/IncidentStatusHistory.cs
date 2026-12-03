namespace UrbanGo.Incident.Domain.Incidents;

public sealed class IncidentStatusHistory
{
    private IncidentStatusHistory() { }

    public IncidentStatusHistory(Guid id, Guid incidentId, IncidentStatus previousStatus, IncidentStatus newStatus,
        Guid? actorId, DateTimeOffset occurredAt, string? observation = null)
    {
        Id = IncidentData.RequiredId(id, nameof(id));
        IncidentId = IncidentData.RequiredId(incidentId, nameof(incidentId));
        if (!Enum.IsDefined(previousStatus))
            throw new ArgumentOutOfRangeException(nameof(previousStatus));
        if (!Enum.IsDefined(newStatus))
            throw new ArgumentOutOfRangeException(nameof(newStatus));
        if (previousStatus == newStatus)
            throw new ArgumentException("El historial requiere un cambio de estado.", nameof(newStatus));

        PreviousStatus = previousStatus;
        NewStatus = newStatus;
        ActorId = actorId is { } actor ? IncidentData.RequiredId(actor, nameof(actorId)) : null;
        OccurredAt = IncidentData.RequiredUtc(occurredAt, nameof(occurredAt));
        Observation = observation;
    }

    public Guid Id { get; private set; }
    public Guid IncidentId { get; private set; }
    public IncidentStatus PreviousStatus { get; private set; }
    public IncidentStatus NewStatus { get; private set; }
    public Guid? ActorId { get; private set; }
    public DateTimeOffset OccurredAt { get; private set; }
    public string? Observation { get; private set; }
}
