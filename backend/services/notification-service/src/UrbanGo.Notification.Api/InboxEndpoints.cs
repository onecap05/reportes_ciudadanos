using System.Net;
using System.Net.Http.Headers;
using Npgsql;
using UrbanGo.Notification.Application;
using UrbanGo.Notification.Infrastructure.Persistence;
namespace UrbanGo.Notification.Api;
public sealed record InboxActor(Guid Id,bool EmailVerified);
public sealed record MarkReadRequest(Guid[]? Ids);
public sealed record PreferencesRequest(bool? StatusUpdates);
public sealed class InboxIdentity(HttpClient http)
{
    public async Task<InboxActor?> ActorAsync(HttpContext ctx,CancellationToken ct)
    {
        if(!AuthenticationHeaderValue.TryParse(ctx.Request.Headers.Authorization.ToString(),out var h)||
            !h.Scheme.Equals("Bearer",StringComparison.OrdinalIgnoreCase)||string.IsNullOrWhiteSpace(h.Parameter)) return null;
        using var req=new HttpRequestMessage(HttpMethod.Get,"/me"); req.Headers.Authorization=h;
        using var res=await http.SendAsync(req,ct);
        if(res.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) return null;
        res.EnsureSuccessStatusCode();
        var actor=await res.Content.ReadFromJsonAsync<InboxActor>(cancellationToken:ct);
        return actor is {EmailVerified:true} && actor.Id!=Guid.Empty ? actor : null;
    }
}
public static class InboxEndpoints
{
    public static void AddInbox(this WebApplicationBuilder builder)
    {
        var cs=builder.Configuration.GetConnectionString("Default")??throw new InvalidOperationException("Missing PostgreSQL connection");
        builder.Services.AddSingleton(_=>NpgsqlDataSource.Create(cs));
        builder.Services.AddSingleton<INotificationStore,NotificationStore>();
        builder.Services.AddHttpClient<InboxIdentity>(c=>{c.BaseAddress=new Uri(builder.Configuration["Identity:BaseUrl"]??"http://identity-service:8080");c.Timeout=TimeSpan.FromSeconds(5);});
        builder.Services.AddHostedService<IncidentNotificationWorker>();
    }
    public static void MapInbox(this WebApplication app)
    {
        app.MapGet("/inbox",async Task<IResult>(bool? unreadOnly,int? limit,int? offset,Guid? municipalityId,HttpContext ctx,InboxIdentity identity,INotificationStore store,CancellationToken ct)=>{
            var a=await identity.ActorAsync(ctx,ct); if(a is null)return Results.Unauthorized();
            if(limit is <1 or >100 || offset is <0 or >100000 || municipalityId==Guid.Empty)return Results.BadRequest();
            return Results.Ok(await store.ListAsync(a.Id,unreadOnly??false,limit??50,offset??0,ct,municipalityId));
        });
        app.MapGet("/inbox/{id:guid}",async Task<IResult>(Guid id,HttpContext ctx,InboxIdentity identity,INotificationStore store,CancellationToken ct)=>{
            var a=await identity.ActorAsync(ctx,ct);if(a is null)return Results.Unauthorized();
            var item=await store.GetAsync(a.Id,id,ct);return item is null?Results.NotFound():Results.Ok(item);
        });
        app.MapPut("/inbox/{id:guid}/read",async Task<IResult>(Guid id,HttpContext ctx,InboxIdentity identity,INotificationStore store,CancellationToken ct)=>{
            var a=await identity.ActorAsync(ctx,ct);if(a is null)return Results.Unauthorized();
            if(await store.GetAsync(a.Id,id,ct) is null)return Results.NotFound();
            await store.MarkReadAsync(a.Id,[id],ct);return Results.NoContent();
        });
        app.MapPost("/inbox/read",async Task<IResult>(MarkReadRequest body,HttpContext ctx,InboxIdentity identity,INotificationStore store,CancellationToken ct)=>{
            var a=await identity.ActorAsync(ctx,ct);if(a is null)return Results.Unauthorized();
            if(body.Ids is null || body.Ids.Length is <1 or >100 || body.Ids.Contains(Guid.Empty))return Results.BadRequest();
            return Results.Ok(new {updated=await store.MarkReadAsync(a.Id,body.Ids.Distinct().ToArray(),ct)});
        });
        app.MapGet("/preferences",async Task<IResult>(HttpContext ctx,InboxIdentity identity,INotificationStore store,CancellationToken ct)=>{
            var a=await identity.ActorAsync(ctx,ct);if(a is null)return Results.Unauthorized();
            return Results.Ok(await store.PreferencesAsync(a.Id,ct));
        });
        app.MapPut("/preferences",async Task<IResult>(PreferencesRequest body,HttpContext ctx,InboxIdentity identity,INotificationStore store,CancellationToken ct)=>{
            var a=await identity.ActorAsync(ctx,ct);if(a is null)return Results.Unauthorized();
            if(body.StatusUpdates is not bool enabled)return Results.BadRequest();
            await store.SetPreferencesAsync(a.Id,enabled,ct);return Results.Ok(new NotificationPreferences(enabled));
        });
    }
}
