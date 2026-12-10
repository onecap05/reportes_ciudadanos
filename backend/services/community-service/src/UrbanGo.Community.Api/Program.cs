using Microsoft.AspNetCore.RateLimiting;
using Npgsql;
using UrbanGo.Community.Api;
using UrbanGo.Community.Application;
using UrbanGo.Community.Infrastructure.Persistence;
using System.Threading.RateLimiting;

var builder=WebApplication.CreateBuilder(args);
builder.Services.AddProblemDetails();
var connection=builder.Configuration.GetConnectionString("Default") ?? throw new InvalidOperationException("Missing PostgreSQL connection");
builder.Services.AddSingleton(_=>NpgsqlDataSource.Create(connection));
builder.Services.AddSingleton<ICommunityStore,CommunityStore>();
builder.Services.AddHttpClient<IdentityAccess>(client=>{
    client.BaseAddress=new Uri(builder.Configuration["Identity:BaseUrl"] ?? "http://identity-service:8080");
    client.Timeout=TimeSpan.FromSeconds(5);
});
builder.Services.AddHostedService<CommunityWorker>();
builder.Services.AddHostedService<AttemptRetentionWorker>();
builder.Services.AddRateLimiter(options=>{
    options.RejectionStatusCode=429;
    options.AddFixedWindowLimiter("confirm",limiter=>{
        limiter.PermitLimit=120; limiter.Window=TimeSpan.FromMinutes(1); limiter.QueueLimit=0;
    });
    options.AddFixedWindowLimiter("public-summary",limiter=>{
        limiter.PermitLimit=600; limiter.Window=TimeSpan.FromMinutes(1); limiter.QueueLimit=0;
    });
});
var app=builder.Build();
app.UseExceptionHandler();
app.UseRateLimiter();
app.MapGet("/health",()=>Results.Ok(new {service="community-service",status="ok"}));
app.MapGet("/info",()=>Results.Ok(new {service="community-service",description="Confirmaciones y prioridad comunitaria"}));
app.MapGet("/incidents/public-summary",async Task<IResult> (string? ids,HttpContext ctx,ICommunityStore store,CancellationToken ct)=>{
    ctx.Response.Headers.CacheControl="no-store";
    if(string.IsNullOrWhiteSpace(ids)) return Results.ValidationProblem(new Dictionary<string,string[]> { ["ids"]=["Envía entre 1 y 100 UUID de incidente."] });
    var raw=ids.Split(',',StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries);
    if(raw.Length is < 1 or > 100) return Results.ValidationProblem(new Dictionary<string,string[]> { ["ids"]=["Envía entre 1 y 100 UUID de incidente."] });
    var parsed=new HashSet<Guid>();
    foreach(var item in raw) {
        if(!Guid.TryParse(item,out var id)||id==Guid.Empty)
            return Results.ValidationProblem(new Dictionary<string,string[]> { ["ids"]=["Envía UUID de incidente válidos."] });
        parsed.Add(id);
    }
    return Results.Ok(await store.PublicSummariesAsync(parsed.ToArray(),ct));
}).RequireRateLimiting("public-summary");
app.MapPost("/incidents/{incidentId:guid}/confirmations",async Task<IResult> (Guid incidentId,HttpContext ctx,IdentityAccess identity,ICommunityStore store,CancellationToken ct)=>{
    var actor=await identity.GetActorAsync(ctx,ct); if(actor is null) return Results.Unauthorized();
    var result=await store.ConfirmAsync(incidentId,actor.Id,ct);
    return result switch {
        ConfirmationResult.Success=>Results.Ok(await store.GetAsync(incidentId,actor.Id,ct)),
        ConfirmationResult.NotFound=>Results.NotFound(new {message="Incidente no disponible."}),
        ConfirmationResult.OwnIncident=>Results.Json(new {message="No puedes confirmar tu propio incidente."},statusCode:403),
        ConfirmationResult.Closed=>Results.Conflict(new {message="Incidente cerrado."}),
        ConfirmationResult.RateLimited=>TooManyAttempts(ctx),
        _=>Results.Conflict(new {message="Ya confirmaste este incidente."})
    };
}).RequireRateLimiting("confirm");
app.MapGet("/incidents/{incidentId:guid}/summary",async Task<IResult> (Guid incidentId,HttpContext ctx,IdentityAccess identity,ICommunityStore store,CancellationToken ct)=>{
    var actor=await identity.GetActorAsync(ctx,ct); if(actor is null) return Results.Unauthorized();
    var summary=await store.GetAsync(incidentId,actor.Id,ct);
    return summary is null ? Results.NotFound() : Results.Ok(summary);
});
app.MapGet("/municipalities/{municipalityId:guid}/ranking",async Task<IResult> (Guid municipalityId,HttpContext ctx,IdentityAccess identity,ICommunityStore store,CancellationToken ct)=>{
    var actor=await identity.GetActorAsync(ctx,ct); if(actor is null) return Results.Unauthorized();
    if(!await identity.IsAdminAsync(ctx,municipalityId,ct)) return Results.StatusCode(403);
    return Results.Ok(await store.RankAsync(municipalityId,actor.Id,ct));
});
app.MapGet("/municipalities/{municipalityId:guid}/metrics",async Task<IResult> (Guid municipalityId,int? days,HttpContext ctx,IdentityAccess identity,ICommunityStore store,CancellationToken ct)=>{
    var actor=await identity.GetActorAsync(ctx,ct); if(actor is null) return Results.Unauthorized();
    if(!await identity.IsAdminAsync(ctx,municipalityId,ct)) return Results.StatusCode(403);
    var period=days ?? 30;
    if(period is < 1 or > 90) return Results.BadRequest(new {message="El periodo debe estar entre 1 y 90 dias."});
    return Results.Ok(await store.MetricsAsync(municipalityId,period,ct));
});
app.MapGet("/municipalities/{municipalityId:guid}/alerts",async Task<IResult> (Guid municipalityId,int? days,HttpContext ctx,IdentityAccess identity,ICommunityStore store,CancellationToken ct)=>{
    var actor=await identity.GetActorAsync(ctx,ct); if(actor is null) return Results.Unauthorized();
    if(!await identity.IsAdminAsync(ctx,municipalityId,ct)) return Results.StatusCode(403);
    var period=days ?? 7;
    if(period is < 1 or > 30) return Results.BadRequest(new {message="El periodo debe estar entre 1 y 30 dias."});
    return Results.Ok(await store.AlertsAsync(municipalityId,period,ct));
});
app.Run();
static IResult TooManyAttempts(HttpContext ctx)
{
    ctx.Response.Headers["Retry-After"]="60";
    return Results.Json(new {message="Demasiados intentos de confirmacion. Espera un minuto e intenta de nuevo."},statusCode:429);
}
public partial class Program { }
