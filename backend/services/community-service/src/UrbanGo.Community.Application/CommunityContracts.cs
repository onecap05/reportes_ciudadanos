using UrbanGo.Shared.Contracts.Events;
namespace UrbanGo.Community.Application;
public sealed record CommunitySummary(Guid IncidentId, Guid MunicipalityId, bool IsOpen,
    int Confirmations, string Priority, long Revision, bool ConfirmedByMe, bool IsAuthor);
public sealed record PublicCommunitySummary(Guid IncidentId, int Confirmations, string Priority);
// Counts describe confirmations still valid in the projection, not historical attempts.
public sealed record ParticipationDay(DateOnly Date, long Confirmations);
public sealed record CommunityMetrics(Guid MunicipalityId, DateOnly From, DateOnly Through,
    long OpenIncidents, long ClosedIncidents, long Confirmations, long Participants, ParticipationDay[] Daily);
public sealed record CommunityAlert(DateTime Bucket, string Reason, Guid? IncidentId, long Attempts, long Accounts);
public sealed record CommunityAlerts(Guid MunicipalityId, int Days, CommunityAlert[] Items, bool HasMore);
public enum ConfirmationResult { Success, NotFound, Closed, OwnIncident, Duplicate, RateLimited }
public sealed record PendingPriority(Guid EventId, string Payload);
public interface ICommunityStore
{
    Task<CommunitySummary?> GetAsync(Guid incident, Guid actor, CancellationToken ct);
    Task<PublicCommunitySummary[]> PublicSummariesAsync(Guid[] incidents, CancellationToken ct);
    Task<CommunityAlerts> AlertsAsync(Guid municipality, int days, CancellationToken ct);
    Task PruneAttemptsAsync(CancellationToken ct);
    Task<CommunityMetrics> MetricsAsync(Guid municipality, int days, CancellationToken ct);
    Task<CommunitySummary[]> RankAsync(Guid municipality, Guid actor, CancellationToken ct);
    Task<ConfirmationResult> ConfirmAsync(Guid incident, Guid actor, CancellationToken ct);
    Task ApplySnapshotAsync(IncidentCommunitySnapshotV1 message, CancellationToken ct);
    Task<PendingPriority?> NextPendingAsync(CancellationToken ct);
    Task MarkPublishedAsync(Guid eventId, CancellationToken ct);
}
