using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal static class IncidentWriteTransaction
{
    public static async Task SaveAsync(IncidentDbContext db, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Lock existing roots in the same order before EF inserts dependency rows for a revision.
        foreach (var entry in db.ChangeTracker.Entries<IncidentAggregate>()
            .Where(entry => entry.State == EntityState.Modified).OrderBy(entry => entry.Entity.Id))
        {
            var revisions = await db.Database.SqlQuery<long>($"""
                SELECT "Revision" AS "Value" FROM incidents WHERE "Id"={entry.Entity.Id} FOR NO KEY UPDATE
                """).ToListAsync(ct);
            ExpectRevision(revisions, entry.Property(row => row.Revision).OriginalValue);
        }

        foreach (var entry in db.ChangeTracker.Entries<WorkOrder>()
            .Where(entry => entry.State == EntityState.Modified).OrderBy(entry => entry.Entity.Id))
        {
            var revisions = await db.Database.SqlQuery<long>($"""
                SELECT "Revision" AS "Value" FROM work_orders WHERE "Id"={entry.Entity.Id} FOR NO KEY UPDATE
                """).ToListAsync(ct);
            ExpectRevision(revisions, entry.Property(row => row.Revision).OriginalValue);
        }

        foreach (var entry in db.ChangeTracker.Entries<WorkOrder>().Where(entry =>
                     (entry.State is EntityState.Added or EntityState.Modified) && entry.Entity.CrewId.HasValue))
        {
            var order = entry.Entity;
            var activity = order.Activity.LastOrDefault();
            if (activity is null || activity.Action == WorkOrderAction.Cancelled) continue;
            var crewId = order.CrewId!.Value;
            var active = await db.Database.SqlQuery<Guid>($"""
                SELECT "Id" AS "Value" FROM repair_crews WHERE "Id"={crewId}
                AND "MunicipalityId"={order.MunicipalityId} AND "IsActive" FOR SHARE
                """).ToListAsync(ct);
            if (active.Count != 1) throw new WorkflowConflict("La cuadrilla ya no está activa.");
            var assigning = activity.Action is WorkOrderAction.Assigned or WorkOrderAction.Reassigned;
            if (assigning && db.ChangeTracker.Entries<Crew>().FirstOrDefault(entry => entry.Entity.Id == crewId) is { } tracked)
            {
                var revision = await db.Set<Crew>().AsNoTracking().Where(crew => crew.Id == crewId).Select(crew => crew.Revision).SingleAsync(ct);
                if (revision != tracked.Entity.Revision) throw new WorkflowConflict("La composición de la cuadrilla cambió. Selecciona nuevamente.");
            }
            if (assigning && !await db.Set<Crew>().AnyAsync(crew => crew.Id == crewId && crew.LeaderId == order.WorkerId, ct))
                throw new WorkflowConflict("El responsable de la cuadrilla cambió. Actualiza la asignación.");
            var required = assigning ? order.WorkerId : activity.ActorId;
            if (!await db.Set<CrewMember>().AnyAsync(member => member.CrewId == crewId && member.WorkerId == required, ct))
                throw new WorkflowConflict("La pertenencia a la cuadrilla cambió.");
        }
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
    }

    private static void ExpectRevision(List<long> rows, long expected)
    {
        if (rows.Count != 1 || rows[0] != expected)
            throw new DbUpdateConcurrencyException("El recurso cambió antes de guardar sus eventos.");
    }
}
