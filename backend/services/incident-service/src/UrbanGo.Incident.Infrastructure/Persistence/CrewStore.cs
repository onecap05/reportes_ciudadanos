using Microsoft.EntityFrameworkCore;
using Npgsql;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Infrastructure.Persistence;

public sealed class CrewStore(IncidentDbContext db) : ICrewStore
{
    public async Task<CrewView[]> ListAsync(Guid municipality, CancellationToken ct) =>
        (await db.Set<Crew>().AsNoTracking().Where(row => row.MunicipalityId == municipality)
            .Include(row => row.Members).OrderBy(row => row.NameKey).ThenBy(row => row.Id).ToListAsync(ct))
            .Select(CrewView.From).ToArray();

    public Task<Crew?> LoadAsync(Guid municipality, Guid id, CancellationToken ct) =>
        db.Set<Crew>().Include(row => row.Members).SingleOrDefaultAsync(row => row.MunicipalityId == municipality && row.Id == id, ct);

    public void Add(Crew crew) => db.Set<Crew>().Add(crew);

    public async Task SaveAsync(CancellationToken ct)
    {
        try
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            foreach (var entry in db.ChangeTracker.Entries<Crew>().Where(entry => entry.State == EntityState.Modified))
            {
                var revisions = await db.Database.SqlQuery<long>($"""
                    SELECT "Revision" AS "Value" FROM repair_crews WHERE "Id"={entry.Entity.Id} FOR NO KEY UPDATE
                    """).ToListAsync(ct);
                if (revisions.Count != 1 || revisions[0] != entry.Property(row => row.Revision).OriginalValue)
                    throw new DbUpdateConcurrencyException();
            }
            foreach (var entry in db.ChangeTracker.Entries<Crew>().Where(entry => entry.State is EntityState.Added or EntityState.Modified).ToArray())
            {
                var crew = entry.Entity;
                var json = System.Text.Json.JsonSerializer.Serialize(CrewView.From(crew));
                db.Set<CrewAudit>().Add(new CrewAudit { Id = Guid.NewGuid(), CrewId = crew.Id, MunicipalityId = crew.MunicipalityId,
                    ActorId = crew.UpdatedBy, Revision = crew.Revision, OccurredAt = crew.UpdatedAt, Snapshot = json });
            }
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new WorkflowConflict("La cuadrilla cambió. Actualiza la lista e inténtalo nuevamente.");
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_repair_crews_MunicipalityId_NameKey" })
        {
            throw new WorkflowConflict("Ya existe una cuadrilla con ese nombre en este municipio.");
        }
    }
}
