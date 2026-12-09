using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Application.Management;

public enum ItineraryState { Draft, Published, Cancelled }

public sealed record ItinerarySummary(Guid Id, Guid MunicipalityId, Guid WorkerId, DateTimeOffset CreatedAt,
    DateTimeOffset? PublishedAt, ItineraryState State, long Revision, Guid? CrewId = null);
public sealed record ItineraryStopState(Guid OrderId, Guid IncidentId, string CategoryCode, WorkOrderStatus Status);
public sealed record ItineraryView(ItinerarySummary Itinerary, RoutePreview? Preview,
    IReadOnlyList<ItineraryStopState> CurrentOrders, bool NeedsReview);
public sealed record PlannableOrder(Guid OrderId, Guid IncidentId, string CategoryCode, WorkOrderStatus Status,
    RoutePoint Position, string? PriorityLevel = null, int? PriorityScore = null, Guid? CrewId = null);
public sealed record ItineraryChange(long Revision, bool AcknowledgeExcluded = false, Guid? ReplacesId = null);
public sealed class ItineraryNotFound : Exception;

public interface IRouteItineraries
{
    Task<Page<ItinerarySummary>> ListAsync(Guid municipality, Guid? worker, PageRequest page, CancellationToken ct);
    Task<ItineraryView?> ReadAsync(Guid municipality, Guid id, Guid? worker, CancellationToken ct);
    Task<ItinerarySummary?> FindAsync(Guid municipality, Guid id, CancellationToken ct);
    Task<ItinerarySummary> SaveAsync(Guid municipality, Guid actor, Guid id, RoutePreview preview, string digest, CancellationToken ct);
    Task<ItinerarySummary?> ReplayAsync(Guid municipality, Guid actor, Guid id, string digest, CancellationToken ct);
    Task<ItinerarySummary> ChangeAsync(Guid municipality, Guid id, ItineraryChange change, bool publish, CancellationToken ct);
    Task<Page<PlannableOrder>> OrdersAsync(Guid municipality, Guid worker, PageRequest page, CancellationToken ct, Guid? crewId = null);
}
