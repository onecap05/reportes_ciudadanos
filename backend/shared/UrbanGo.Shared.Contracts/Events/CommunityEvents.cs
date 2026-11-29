namespace UrbanGo.Shared.Contracts.Events;

// Incident publica una instantanea completa con revision creciente por incidente.
public sealed record IncidentCommunitySnapshotV1(Guid EventId, DateTimeOffset OccurredAt,
    Guid IncidentId, Guid MunicipalityId, long Revision, bool IsOpenForConfirmation,
    Guid[] AuthorIds)
{
    public const string QueueName = "urbango.community.incident-snapshots.v1";
}

// Incident consume de forma idempotente por EventId y conserva la mayor Revision.
public sealed record IncidentCommunityPriorityChangedV1(Guid EventId, DateTimeOffset OccurredAt,
    Guid IncidentId, Guid MunicipalityId, long Revision, int CommunityScore, string Level)
{
    public const string QueueName = "urbango.incident.community-priority.v1";
}
