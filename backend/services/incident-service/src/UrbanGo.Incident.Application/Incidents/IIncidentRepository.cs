using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Application.Incidents;

public interface IIncidentRepository
{
    void Add(IncidentAggregate incident);
    Task<IncidentAggregate?> FindAsync(Guid id, CancellationToken cancellationToken);
    Task SaveChangesAsync(CancellationToken cancellationToken);
}
