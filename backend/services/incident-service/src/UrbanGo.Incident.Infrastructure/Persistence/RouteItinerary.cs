using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class RouteItinerary
{
    private RouteItinerary() { }

    public RouteItinerary(Guid id, Guid actor, RoutePreview preview, string snapshot, string digest, DateTimeOffset now)
    {
        Id = id;
        CreatedBy = actor;
        MunicipalityId = preview.MunicipalityId;
        WorkerId = preview.WorkerId;
        CrewId = preview.CrewId;
        Snapshot = snapshot;
        Digest = digest;
        CreatedAt = now;
        State = ItineraryState.Draft;
        Revision = 1;
    }

    public Guid Id { get; private set; }
    public Guid CreatedBy { get; private set; }
    public Guid MunicipalityId { get; private set; }
    public Guid WorkerId { get; private set; }
    public Guid? CrewId { get; private set; }
    public string Snapshot { get; private set; } = null!;
    public string Digest { get; private set; } = null!;
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset? PublishedAt { get; private set; }
    public ItineraryState State { get; private set; }
    public long Revision { get; private set; }

    public void Publish(DateTimeOffset now)
    {
        if (State != ItineraryState.Draft) throw new WorkflowConflict("Solo se puede publicar un borrador.");
        State = ItineraryState.Published;
        PublishedAt = now;
        Revision++;
    }

    public void Cancel()
    {
        if (State == ItineraryState.Cancelled) throw new WorkflowConflict("El itinerario ya está cancelado.");
        State = ItineraryState.Cancelled;
        Revision++;
    }
}
