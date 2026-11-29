namespace UrbanGo.Shared.Contracts.Events;

// Contratos de integración versionados; no compartir entidades del dominio.
public sealed record IncidentCreatedV1(
    Guid EventId, DateTimeOffset OccurredAt,
    Guid IncidentId, Guid MunicipalityId, string CategoryCode,
    double Latitude, double Longitude);

public sealed record IncidentStatusChangedV1(
    Guid EventId, DateTimeOffset OccurredAt,
    Guid IncidentId, Guid MunicipalityId,
    string PreviousStatus, string NewStatus);

public sealed record IncidentPriorityChangedV1(
    Guid EventId, DateTimeOffset OccurredAt,
    Guid IncidentId, Guid MunicipalityId,
    int CommunityScore);

public sealed record IncidentResolvedV1(
    Guid EventId, DateTimeOffset OccurredAt,
    Guid IncidentId, Guid MunicipalityId);
