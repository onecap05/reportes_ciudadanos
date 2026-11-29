using System.Text.Json;
using Npgsql;
using UrbanGo.Community.Application;
using UrbanGo.Community.Domain;
using UrbanGo.Shared.Contracts.Events;
namespace UrbanGo.Community.Infrastructure.Persistence;

public sealed class CommunityStore(NpgsqlDataSource data) : ICommunityStore
{
    private sealed record Projection(Guid Municipality, long SourceRevision, bool Open, Guid[] Authors);
    private static NpgsqlCommand Cmd(NpgsqlConnection c, NpgsqlTransaction? tx, string sql,
        params (string Name, object Value)[] args)
    {
        var cmd = new NpgsqlCommand(sql, c, tx);
        foreach (var arg in args) cmd.Parameters.AddWithValue(arg.Name, arg.Value);
        return cmd;
    }
    private static async Task<Projection?> LockAsync(NpgsqlConnection c, NpgsqlTransaction tx,
        Guid incident, CancellationToken ct)
    {
        await using var cmd = Cmd(c, tx, "SELECT municipality_id,source_revision,is_open,author_ids FROM community_incidents WHERE incident_id=@i FOR UPDATE", ("i",incident));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? new Projection(r.GetGuid(0), r.GetInt64(1), r.GetBoolean(2), r.GetFieldValue<Guid[]>(3)) : null;
    }
    private static async Task<int> CountAsync(NpgsqlConnection c, NpgsqlTransaction tx, Guid incident, CancellationToken ct)
    {
        await using var cmd = Cmd(c, tx, "SELECT count(*)::int FROM community_confirmations WHERE incident_id=@i", ("i",incident));
        return (int)(await cmd.ExecuteScalarAsync(ct))!;
    }
    private static async Task EnqueueAsync(NpgsqlConnection c, NpgsqlTransaction tx, Guid incident,
        Guid municipality, int score, CancellationToken ct)
    {
        await using var revision = Cmd(c, tx, "UPDATE community_incidents SET priority_revision=priority_revision+1 WHERE incident_id=@i RETURNING priority_revision", ("i",incident));
        var version = (long)(await revision.ExecuteScalarAsync(ct))!;
        var ev = new IncidentCommunityPriorityChangedV1(Guid.NewGuid(), DateTimeOffset.UtcNow,
            incident, municipality, version, score, CommunityPriority.Level(score));
        await using var add = Cmd(c, tx, "INSERT INTO community_outbox(event_id,payload) VALUES(@e,@p)", ("e",ev.EventId),("p",JsonSerializer.Serialize(ev)));
        await add.ExecuteNonQueryAsync(ct);
    }
    public async Task<ConfirmationResult> ConfirmAsync(Guid incident, Guid actor, CancellationToken ct)
    {
        await using var c = await data.OpenConnectionAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        var row = await LockAsync(c, tx, incident, ct);
        if (row is null) return ConfirmationResult.NotFound;
        if (!row.Open) return ConfirmationResult.Closed;
        if (row.Authors.Contains(actor)) return ConfirmationResult.OwnIncident;
        await using var insert = Cmd(c, tx, "INSERT INTO community_confirmations(incident_id,user_id) VALUES(@i,@u) ON CONFLICT DO NOTHING", ("i",incident),("u",actor));
        if (await insert.ExecuteNonQueryAsync(ct) == 0) return ConfirmationResult.Duplicate;
        await EnqueueAsync(c, tx, incident, row.Municipality, await CountAsync(c,tx,incident,ct),ct);
        await tx.CommitAsync(ct);
        return ConfirmationResult.Success;
    }
    public async Task ApplySnapshotAsync(IncidentCommunitySnapshotV1 m, CancellationToken ct)
    {
        if (m.EventId == Guid.Empty || m.IncidentId == Guid.Empty || m.MunicipalityId == Guid.Empty ||
            m.Revision <= 0 || m.AuthorIds is null || m.AuthorIds.Length == 0 || m.AuthorIds.Contains(Guid.Empty))
            throw new ArgumentException("Invalid incident snapshot");
        await using var c = await data.OpenConnectionAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await using var inbox = Cmd(c, tx, "INSERT INTO community_inbox(event_id) VALUES(@e) ON CONFLICT DO NOTHING", ("e",m.EventId));
        if (await inbox.ExecuteNonQueryAsync(ct) == 0) return;
        // The insert and row lock serialize simultaneous snapshots and confirmations.
        await using var seed = Cmd(c, tx, "INSERT INTO community_incidents(incident_id,municipality_id,source_revision,is_open,author_ids) VALUES(@i,@m,@r,@o,@a) ON CONFLICT DO NOTHING", ("i",m.IncidentId),("m",m.MunicipalityId),("r",m.Revision),("o",m.IsOpenForConfirmation),("a",m.AuthorIds.Distinct().ToArray()));
        var created = await seed.ExecuteNonQueryAsync(ct) == 1;
        var current = await LockAsync(c,tx,m.IncidentId,ct) ?? throw new InvalidOperationException();
        if (!created && current.Municipality != m.MunicipalityId) throw new ArgumentException("Municipality cannot change");
        if (!created && current.SourceRevision < m.Revision)
        {
            var before = await CountAsync(c,tx,m.IncidentId,ct);
            await using var update = Cmd(c,tx,"UPDATE community_incidents SET source_revision=@r,is_open=@o,author_ids=@a WHERE incident_id=@i", ("r",m.Revision),("o",m.IsOpenForConfirmation),("a",m.AuthorIds.Distinct().ToArray()),("i",m.IncidentId));
            await update.ExecuteNonQueryAsync(ct);
            // A newly linked author cannot keep a confirmation on their own incident.
            await using var prune = Cmd(c,tx,"DELETE FROM community_confirmations WHERE incident_id=@i AND user_id=ANY(@a)", ("i",m.IncidentId),("a",m.AuthorIds));
            await prune.ExecuteNonQueryAsync(ct);
            var after = await CountAsync(c,tx,m.IncidentId,ct);
            if (after != before) await EnqueueAsync(c,tx,m.IncidentId,m.MunicipalityId,after,ct);
        }
        await tx.CommitAsync(ct);
    }
    private const string SummarySql = """
        SELECT i.incident_id,i.municipality_id,i.is_open,
          (SELECT count(*)::int FROM community_confirmations v WHERE v.incident_id=i.incident_id) AS score,
          i.priority_revision,
          EXISTS(SELECT 1 FROM community_confirmations v WHERE v.incident_id=i.incident_id AND v.user_id=@u)
        FROM community_incidents i
        """;
    private static CommunitySummary Read(NpgsqlDataReader r) => new(r.GetGuid(0),r.GetGuid(1),r.GetBoolean(2),r.GetInt32(3),CommunityPriority.Level(r.GetInt32(3)),r.GetInt64(4),r.GetBoolean(5));
    public async Task<CommunitySummary?> GetAsync(Guid incident, Guid actor, CancellationToken ct)
    {
        await using var c = await data.OpenConnectionAsync(ct);
        await using var cmd = Cmd(c,null,SummarySql+" WHERE i.incident_id=@i",("i",incident),("u",actor));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? Read(r) : null;
    }
    public async Task<CommunitySummary[]> RankAsync(Guid municipality, Guid actor, CancellationToken ct)
    {
        await using var c = await data.OpenConnectionAsync(ct);
        await using var cmd = Cmd(c,null,SummarySql+" WHERE i.municipality_id=@m AND i.is_open ORDER BY score DESC,i.incident_id LIMIT 100",("m",municipality),("u",actor));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        var result = new List<CommunitySummary>();
        while(await r.ReadAsync(ct)) result.Add(Read(r));
        return result.ToArray();
    }
    public async Task<PendingPriority?> NextPendingAsync(CancellationToken ct)
    {
        await using var c = await data.OpenConnectionAsync(ct);
        await using var cmd = Cmd(c,null,"SELECT event_id,payload FROM community_outbox WHERE published_at IS NULL ORDER BY created_at,event_id LIMIT 1");
        await using var r = await cmd.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? new(r.GetGuid(0),r.GetString(1)) : null;
    }
    public async Task MarkPublishedAsync(Guid eventId, CancellationToken ct)
    {
        await using var c = await data.OpenConnectionAsync(ct);
        await using var cmd = Cmd(c,null,"UPDATE community_outbox SET published_at=now() WHERE event_id=@e AND published_at IS NULL",("e",eventId));
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
