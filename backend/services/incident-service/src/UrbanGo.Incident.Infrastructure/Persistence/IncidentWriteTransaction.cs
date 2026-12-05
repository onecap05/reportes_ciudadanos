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

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
    }

    private static void ExpectRevision(List<long> rows, long expected)
    {
        if (rows.Count != 1 || rows[0] != expected)
            throw new DbUpdateConcurrencyException("El recurso cambió antes de guardar sus eventos.");
    }
}
