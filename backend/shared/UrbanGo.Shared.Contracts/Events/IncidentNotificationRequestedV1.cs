namespace UrbanGo.Shared.Contracts.Events;

// Trusted Incident producer resolves recipients before publishing; one event per recipient.
public sealed record IncidentNotificationRequestedV1(Guid EventId, DateTimeOffset OccurredAt,
    Guid UserId, Guid IncidentId, Guid MunicipalityId, string Kind)
{
    public const string QueueName = "urbango.notification.incident.v1";
}
