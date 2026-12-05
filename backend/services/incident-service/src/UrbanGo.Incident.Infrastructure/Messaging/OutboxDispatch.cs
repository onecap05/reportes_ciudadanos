using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using UrbanGo.Incident.Application.Messaging;
using UrbanGo.Incident.Infrastructure.Persistence;

namespace UrbanGo.Incident.Infrastructure.Messaging;

internal sealed class IncidentOutbox(IncidentDbContext db) : IIncidentOutbox
{
    public void Add(OutgoingIncidentEvent message) => db.Outbox.Add(new OutboxEvent(message));
}

internal interface IOutboxPublisher
{
    Task PublishAsync(OutboxEvent message, CancellationToken ct);
}

internal sealed class OutboxDispatch(IncidentDbContext db, IOutboxPublisher publisher, TimeProvider clock,
    ILogger<OutboxDispatch> logger)
{
    public async Task<bool> RunOnceAsync(CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var locked = await db.Outbox.FromSql($"""
            SELECT candidate.* FROM incident_outbox AS candidate
            WHERE candidate."PublishedAt" IS NULL AND candidate."NextAttemptAt" <= {clock.GetUtcNow()}
              AND NOT EXISTS (
                SELECT 1 FROM incident_outbox AS earlier
                WHERE earlier."IncidentId" = candidate."IncidentId" AND earlier."PublishedAt" IS NULL
                  AND (earlier."Revision", earlier."Position") < (candidate."Revision", candidate."Position"))
            ORDER BY candidate."NextAttemptAt", candidate."EventId"
            LIMIT 1 FOR UPDATE OF candidate SKIP LOCKED
            """).ToListAsync(ct);
        if (locked.Count == 0) return false;
        var message = locked[0];

        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(10));
        try
        {
            await publisher.PublishAsync(message, deadline.Token);
            message.Published(clock.GetUtcNow());
        }
        catch (Exception error) when (!ct.IsCancellationRequested)
        {
            // Only log the error class. Broker text may contain sensitive connection details.
            var reason = error is OperationCanceledException ? "publish_timeout" : error.GetType().Name;
            message.Failed(clock.GetUtcNow(), reason);
            logger.LogWarning("Incident outbox event {EventId} attempt {Attempts} failed ({Reason}).",
                message.EventId, message.Attempts, reason);
        }

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return true;
    }
}
