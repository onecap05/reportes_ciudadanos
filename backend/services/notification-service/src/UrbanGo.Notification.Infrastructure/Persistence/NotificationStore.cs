using Npgsql;
using UrbanGo.Notification.Application;
using UrbanGo.Notification.Domain;
using UrbanGo.Shared.Contracts.Events;
namespace UrbanGo.Notification.Infrastructure.Persistence;
public sealed class NotificationStore(NpgsqlDataSource data) : INotificationStore
{
    private static NpgsqlCommand Cmd(NpgsqlConnection c,NpgsqlTransaction? tx,string sql,params (string Name,object Value)[] args)
    {
        var cmd = new NpgsqlCommand(sql,c,tx);
        foreach(var arg in args) cmd.Parameters.AddWithValue(arg.Name,arg.Value);
        return cmd;
    }
    public async Task ApplyAsync(IncidentNotificationRequestedV1 evt,CancellationToken ct)
    {
        if(evt.EventId==Guid.Empty || evt.UserId==Guid.Empty || evt.IncidentId==Guid.Empty || evt.MunicipalityId==Guid.Empty || evt.OccurredAt==default)
            throw new ArgumentException("Invalid event");
        var template=NotificationTemplate.For(evt.Kind);
        await using var c=await data.OpenConnectionAsync(ct);
        await using var tx=await c.BeginTransactionAsync(ct);
        await using var inbox=Cmd(c,tx,"INSERT INTO notification_inbox(event_id) VALUES(@e) ON CONFLICT DO NOTHING",("e",evt.EventId));
        if(await inbox.ExecuteNonQueryAsync(ct)==0) return;
        await using var insert=Cmd(c,tx,"""
            INSERT INTO notifications(id,user_id,incident_id,municipality_id,kind,title,message,created_at)
            SELECT @e,@u,@i,@m,@k,@t,@b,@at
            WHERE NOT @optional OR COALESCE((SELECT status_updates FROM notification_preferences WHERE user_id=@u),true)
            """,("e",evt.EventId),("u",evt.UserId),("i",evt.IncidentId),("m",evt.MunicipalityId),("k",evt.Kind),
            ("t",template.Title),("b",template.Message),("at",evt.OccurredAt.ToUniversalTime()),("optional",template.Optional));
        await insert.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
    }
    private const string Columns="id,incident_id,municipality_id,kind,title,message,created_at,read_at";
    private static NotificationItem Read(NpgsqlDataReader r)=>new(r.GetGuid(0),r.GetGuid(1),r.GetGuid(2),r.GetString(3),r.GetString(4),r.GetString(5),
        r.GetFieldValue<DateTimeOffset>(6),r.IsDBNull(7)?null:r.GetFieldValue<DateTimeOffset>(7));
    public async Task<IReadOnlyList<NotificationItem>> ListAsync(Guid user,bool unreadOnly,int limit,int offset,CancellationToken ct,Guid? municipalityId=null)
    {
        await using var c=await data.OpenConnectionAsync(ct);
        await using var cmd=Cmd(c,null,$"SELECT {Columns} FROM notifications WHERE user_id=@u AND (NOT @scoped OR municipality_id=@m) AND (NOT @unread OR read_at IS NULL) ORDER BY created_at DESC,id LIMIT @lim OFFSET @off",("u",user),("scoped",municipalityId.HasValue),("m",municipalityId.GetValueOrDefault()),("unread",unreadOnly),("lim",limit),("off",offset));
        await using var r=await cmd.ExecuteReaderAsync(ct);
        var result=new List<NotificationItem>(); while(await r.ReadAsync(ct)) result.Add(Read(r)); return result;
    }
    public async Task<NotificationItem?> GetAsync(Guid user,Guid id,CancellationToken ct)
    {
        await using var c=await data.OpenConnectionAsync(ct);
        await using var cmd=Cmd(c,null,$"SELECT {Columns} FROM notifications WHERE user_id=@u AND id=@id",("u",user),("id",id));
        await using var r=await cmd.ExecuteReaderAsync(ct); return await r.ReadAsync(ct)?Read(r):null;
    }
    public async Task<int> MarkReadAsync(Guid user,Guid[] ids,CancellationToken ct)
    {
        await using var c=await data.OpenConnectionAsync(ct);
        await using var cmd=Cmd(c,null,"UPDATE notifications SET read_at=now() WHERE user_id=@u AND id=ANY(@ids) AND read_at IS NULL",("u",user),("ids",ids));
        return await cmd.ExecuteNonQueryAsync(ct);
    }
    public async Task<NotificationPreferences> PreferencesAsync(Guid user,CancellationToken ct)
    {
        await using var c=await data.OpenConnectionAsync(ct);
        await using var cmd=Cmd(c,null,"SELECT status_updates FROM notification_preferences WHERE user_id=@u",("u",user));
        var value=await cmd.ExecuteScalarAsync(ct); return new(value is not bool flag || flag);
    }
    public async Task SetPreferencesAsync(Guid user,bool statusUpdates,CancellationToken ct)
    {
        await using var c=await data.OpenConnectionAsync(ct);
        await using var cmd=Cmd(c,null,"INSERT INTO notification_preferences(user_id,status_updates) VALUES(@u,@s) ON CONFLICT(user_id) DO UPDATE SET status_updates=EXCLUDED.status_updates",("u",user),("s",statusUpdates));
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
