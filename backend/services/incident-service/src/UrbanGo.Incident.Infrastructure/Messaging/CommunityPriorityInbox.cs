using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Infrastructure.Persistence;
using UrbanGo.Shared.Contracts.Events;

namespace UrbanGo.Incident.Infrastructure.Messaging;

internal enum PriorityReceipt { Applied, Ignored, Invalid }

internal sealed class CommunityPriorityInbox(IncidentDbContext db, TimeProvider clock)
{
    private static readonly JsonSerializerOptions WireJson = new(JsonSerializerDefaults.Web)
    {
        NumberHandling = JsonNumberHandling.Strict
    };

    public async Task<PriorityReceipt> ReceiveAsync(ReadOnlyMemory<byte> body, CancellationToken ct)
    {
        if (body.Length is 0 or > 16 * 1024) return PriorityReceipt.Invalid;
        IncidentCommunityPriorityChangedV1? value;
        try { value = JsonSerializer.Deserialize<IncidentCommunityPriorityChangedV1>(body.Span, WireJson); }
        catch (JsonException) { return PriorityReceipt.Invalid; }

        if (value is null || value.EventId == Guid.Empty || value.IncidentId == Guid.Empty || value.MunicipalityId == Guid.Empty ||
            value.Revision <= 0 || value.OccurredAt == default || value.CommunityScore < 0 ||
            value.Level != (value.CommunityScore >= 8 ? "high" : value.CommunityScore >= 3 ? "medium" : "low"))
            return PriorityReceipt.Invalid;

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        if (!await db.Incidents.AnyAsync(row => row.Id == value.IncidentId && row.MunicipalityId == value.MunicipalityId, ct))
            return PriorityReceipt.Invalid;

        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO community_priority_inbox ("EventId", "IncidentId", "MunicipalityId", "Revision", "ReceivedAt")
            VALUES ({value.EventId}, {value.IncidentId}, {value.MunicipalityId}, {value.Revision}, {clock.GetUtcNow()})
            ON CONFLICT ("EventId") DO NOTHING
            """, ct);
        if (inserted == 0) return PriorityReceipt.Ignored;

        var applied = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO incident_community_priority ("IncidentId", "MunicipalityId", "Revision", "Score", "Level", "OccurredAt")
            VALUES ({value.IncidentId}, {value.MunicipalityId}, {value.Revision}, {value.CommunityScore}, {value.Level}, {value.OccurredAt.ToUniversalTime()})
            ON CONFLICT ("IncidentId") DO UPDATE
            SET "Revision" = EXCLUDED."Revision", "Score" = EXCLUDED."Score", "Level" = EXCLUDED."Level",
                "OccurredAt" = EXCLUDED."OccurredAt"
            WHERE incident_community_priority."Revision" < EXCLUDED."Revision"
            """, ct);
        await transaction.CommitAsync(ct);
        return applied == 0 ? PriorityReceipt.Ignored : PriorityReceipt.Applied;
    }
}
