using UrbanGo.Shared.Contracts.Events;
namespace UrbanGo.Community.Application;
public sealed record CommunitySummary(Guid IncidentId, Guid MunicipalityId, bool IsOpen,
    int Confirmations, string Priority, long Revision, bool ConfirmedByMe);
public enum ConfirmationResult { Success, NotFound, Closed, OwnIncident, Duplicate }
public sealed record PendingPriority(Guid EventId, string Payload);
public interface ICommunityStore
{
    Task<CommunitySummary?> GetAsync(Guid incident, Guid actor, CancellationToken ct);
    Task<CommunitySummary[]> RankAsync(Guid municipality, Guid actor, CancellationToken ct);
    Task<ConfirmationResult> ConfirmAsync(Guid incident, Guid actor, CancellationToken ct);
    Task ApplySnapshotAsync(IncidentCommunitySnapshotV1 message, CancellationToken ct);
    Task<PendingPriority?> NextPendingAsync(CancellationToken ct);
    Task MarkPublishedAsync(Guid eventId, CancellationToken ct);
}
