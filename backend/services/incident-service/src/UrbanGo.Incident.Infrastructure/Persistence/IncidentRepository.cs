using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Application.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class IncidentRepository(IncidentDbContext db) : IIncidentRepository
{
    public void Add(IncidentAggregate incident) => db.Incidents.Add(incident);

    public Task<IncidentAggregate?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        db.Incidents.Include(incident => incident.Reports)
            .SingleOrDefaultAsync(incident => incident.Id == id, cancellationToken);

    public async Task SaveChangesAsync(CancellationToken cancellationToken) =>
        await db.SaveChangesAsync(cancellationToken);
}
