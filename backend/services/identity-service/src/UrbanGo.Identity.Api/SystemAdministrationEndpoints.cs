using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Identity.Domain.Entities;
using UrbanGo.Identity.Infrastructure.Persistence;

namespace UrbanGo.Identity.Api;

internal static class SystemAdministrationEndpoints
{
    internal static Guid Actor(HttpContext context) => Guid.Parse(context.User.FindFirstValue("sub")!);
    internal static IQueryable<User> Verified(IdentityDbContext db) => db.Users.Where(x => x.IsActive && x.EmailVerified);
    internal static Task<bool> IsAdmin(IdentityDbContext db, Guid actor, CancellationToken ct) =>
        db.SystemAdministrators.AnyAsync(x => x.UserId == actor && Verified(db).Any(u => u.Id == actor), ct);
    internal static Task<bool> CanInvite(IdentityDbContext db, Guid actor, string role, Guid municipality, CancellationToken ct) =>
        role == "municipal" ? IsAdmin(db, actor, ct) : role == "worker" ?
        db.MunicipalRoles.AnyAsync(x => x.UserId == actor && x.Role == "municipal" &&
            x.MunicipalityId == municipality && !x.IsSuspended && Verified(db).Any(u => u.Id == actor), ct)
        : Task.FromResult(false);

    internal static Task LockAssignments(IdentityDbContext db, CancellationToken ct) =>
        db.Database.ExecuteSqlRawAsync("LOCK TABLE municipal_role_assignments IN SHARE ROW EXCLUSIVE MODE", ct);

    internal static AdministrativeAudit Audit(HttpContext http, string action, Guid? resource = null, Guid? municipality = null,
        string result = "ok") => new()
    {
        ActorId = Actor(http), Action = action, ResourceId = resource, MunicipalityId = municipality,
        Result = result, CorrelationId = http.TraceIdentifier[..Math.Min(128, http.TraceIdentifier.Length)]
    };

    internal static RouteGroupBuilder MapSystemAdministration(this WebApplication app)
    {
        var admin = app.MapGroup("/admin").RequireAuthorization()
            .AddEndpointFilter(async (context, next) =>
            {
                var http = context.HttpContext;
                http.Response.Headers.CacheControl = "no-store";
                var db = http.RequestServices.GetRequiredService<IdentityDbContext>();
                return await IsAdmin(db, Actor(http), http.RequestAborted) ? await next(context) : Results.StatusCode(403);
            });
        admin.MapGet("/access", () => Results.NoContent());
        admin.MapGet("/dashboard", Dashboard);
        admin.MapGet("/municipalities", async (MunicipalCatalog catalog, IdentityDbContext db, CancellationToken ct) =>
        {
            var municipalities = await catalog.List(ct);
            var official = municipalities.Select(x => x.StateCode + x.MunicipalityCode).ToHashSet();
            var requested = await db.MunicipalityIncorporations.AsNoTracking().OrderBy(x => x.Code).ToArrayAsync(ct);
            return Results.Ok(new { municipalities, pending = requested.Where(x => !official.Contains(x.Code)) });
        });
        admin.MapPost("/municipalities/requests", RequestIncorporation).RequireRateLimiting("credentials");
        admin.MapPut("/municipalities/{id:guid}/active", ChangeMunicipality).RequireRateLimiting("credentials");
        admin.MapGet("/managers", Managers);
        admin.MapPost("/managers/{userId:guid}/municipalities/{municipalityId:guid}", ChangeManager).RequireRateLimiting("credentials");
        admin.MapGet("/audit", AuditLog);
        app.MapPost("/municipalities/{municipalityId:guid}/workers/{userId:guid}", ChangeWorker)
            .RequireAuthorization().RequireRateLimiting("credentials");
        return admin;
    }

    private static async Task<IResult> Dashboard(IdentityDbContext db, MunicipalCatalog catalog, CancellationToken ct)
    {
        var municipalities = await catalog.List(ct);
        var roles = db.MunicipalRoles.Where(x => !x.IsSuspended && Verified(db).Any(u => u.Id == x.UserId));
        return Results.Ok(new
        {
            registered = municipalities.Length, active = municipalities.Count(x => x.IsActive),
            inactive = municipalities.Count(x => !x.IsActive),
            managers = await roles.Where(x => x.Role == "municipal").Select(x => x.UserId).Distinct().CountAsync(ct),
            workers = await db.MunicipalRoles.Where(x => x.Role == "worker").Select(x => x.UserId).Distinct().CountAsync(ct),
            municipalities
        });
    }

    private static async Task<IResult> RequestIncorporation(IncorporationInput input, HttpContext http, IdentityDbContext db,
        MunicipalCatalog catalog, CancellationToken ct)
    {
        if (input.Code is not { Length: 5 } code || code.Any(c => c is < '0' or > '9'))
            return Error(400, "Introduce la clave INEGI de cinco dígitos.");
        if ((await catalog.List(ct)).Any(x => x.StateCode + x.MunicipalityCode == code))
            return Error(409, "El municipio ya tiene cobertura incorporada.");
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlRawAsync("LOCK TABLE municipality_incorporations IN SHARE ROW EXCLUSIVE MODE", ct);
        if (await db.MunicipalityIncorporations.AnyAsync(x => x.Code == code, ct))
            return Error(409, "La clave INEGI ya tiene una solicitud.");
        var request = new MunicipalityIncorporation { Code = code };
        db.Add(request);
        db.Add(Audit(http, "municipality.incorporation-requested", request.Id));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Ok(request);
    }

    private static async Task<IResult> ChangeMunicipality(Guid id, ActiveInput input, HttpContext http,
        IdentityDbContext db, MunicipalCatalog catalog, CancellationToken ct)
    {
        if (input.Active is not bool active) return Error(400, "Indica si el municipio estará activo.");
        var audit = Audit(http, active ? "municipality.activate" : "municipality.deactivate", id, id, "pending");
        db.Add(audit);
        await db.SaveChangesAsync(ct);
        var status = await catalog.Change(id, active, http.Request.Headers.Authorization.ToString(), audit.CorrelationId, ct);
        audit.Result = status == 204 ? "ok" : status.ToString();
        await db.SaveChangesAsync(ct);
        return status == 204 ? Results.NoContent() : Error(status, "Geospatial no confirmó el cambio de estado.");
    }

    private static async Task<IResult> Managers(Guid? municipalityId, string? search, int? offset, IdentityDbContext db, CancellationToken ct)
    {
        if (search?.Length > 100 || !ValidOffset(offset)) return Error(400, "Filtros inválidos.");
        var query = from assignment in db.MunicipalRoles.AsNoTracking()
                    join user in db.Users.AsNoTracking() on assignment.UserId equals user.Id
                    where assignment.Role == "municipal" && (municipalityId == null || assignment.MunicipalityId == municipalityId)
                    select new { assignment.UserId, assignment.MunicipalityId, assignment.IsSuspended, assignment.AssignedAt,
                        user.Name, user.Surname, user.Email, user.IsActive, user.EmailVerified };
        if (!string.IsNullOrWhiteSpace(search))
        {
            var match = search.Trim().ToLowerInvariant();
            query = query.Where(x => (x.Name + " " + x.Surname).ToLower().Contains(match));
        }
        return Results.Ok(await query.OrderBy(x => x.Surname).ThenBy(x => x.UserId).ThenBy(x => x.MunicipalityId)
            .Skip(offset ?? 0).Take(51).ToArrayAsync(ct));
    }

    private static Task<IResult> ChangeManager(Guid userId, Guid municipalityId, AssignmentInput input,
        HttpContext http, IdentityDbContext db, MunicipalCatalog catalog, CancellationToken ct) =>
        ChangeAssignment(userId, municipalityId, "municipal", input, http, db, catalog, ct);

    private static Task<IResult> ChangeWorker(Guid userId, Guid municipalityId, AssignmentInput input,
        HttpContext http, IdentityDbContext db, MunicipalCatalog catalog, CancellationToken ct) =>
        ChangeAssignment(userId, municipalityId, "worker", input, http, db, catalog, ct);

    private static async Task<IResult> ChangeAssignment(Guid userId, Guid municipality, string role, AssignmentInput input,
        HttpContext http, IdentityDbContext db, MunicipalCatalog catalog, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "no-store";
        var actor = Actor(http);
        if (!await CanInvite(db, actor, role, municipality, ct)) return Results.StatusCode(403);
        if (input.Action is not ("suspend" or "resume" or "revoke" or "transfer")) return Error(400, "Acción inválida.");
        if (input.Action == "transfer" && (role != "municipal" || input.Destination is not Guid target ||
            target == municipality || target == Guid.Empty)) return Error(400, "Elige otro municipio.");
        if ((input.Action == "transfer" || input.Action == "resume") &&
            !await catalog.IsActive(input.Action == "transfer" ? input.Destination!.Value : municipality, ct))
            return Error(409, "El municipio debe estar activo.");
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAssignments(db, ct);
        if (!await CanInvite(db, actor, role, municipality, ct)) return Results.StatusCode(403);
        var row = await db.MunicipalRoles.SingleOrDefaultAsync(x => x.UserId == userId && x.MunicipalityId == municipality && x.Role == role, ct);
        if (row is null) return Results.NotFound();
        if (role == "municipal" && input.Action != "resume" && !row.IsSuspended &&
            await db.MunicipalRoles.AnyAsync(x => x.MunicipalityId == municipality && x.Role == "worker", ct) &&
            !await db.MunicipalRoles.AnyAsync(x => x.MunicipalityId == municipality && x.Role == "municipal" &&
                x.UserId != userId && !x.IsSuspended && Verified(db).Any(u => u.Id == x.UserId), ct))
            return Error(409, "Incorpora otro encargado activo antes de retirar este acceso.");
        if (input.Action is "resume" or "transfer" && !await Verified(db).AnyAsync(x => x.Id == userId, ct))
            return Error(409, "La cuenta debe estar activa y verificada.");
        if (input.Action == "transfer")
        {
            var destination = input.Destination!.Value;
            if (await db.MunicipalRoles.AnyAsync(x => x.UserId == userId && x.MunicipalityId == destination && x.Role == role, ct))
                return Error(409, "La cuenta ya tiene una asignación en el municipio de destino.");
            db.MunicipalRoles.Add(new(userId, destination, role, actor));
            db.Add(Audit(http, "municipal.transfer-in", userId, destination));
        }
        if (input.Action == "suspend") row.Suspend();
        else if (input.Action == "resume") row.Resume();
        else db.Remove(row);
        db.Add(Audit(http, role + "." + input.Action, userId, municipality));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.NoContent();
    }

    private static async Task<IResult> AuditLog(int? offset, string? action, Guid? municipalityId, IdentityDbContext db, CancellationToken ct)
    {
        if (!ValidOffset(offset) || action?.Length > 80) return Error(400, "Filtros inválidos.");
        var query = db.AdministrativeAudits.AsNoTracking().Where(x => (action == null || x.Action == action) &&
            (municipalityId == null || x.MunicipalityId == municipalityId));
        return Results.Ok(await query.OrderByDescending(x => x.OccurredAt).ThenByDescending(x => x.Id)
            .Skip(offset ?? 0).Take(51).ToArrayAsync(ct));
    }
    internal static bool ValidOffset(int? offset) => offset is null or >= 0 and <= 100_000;
    internal static IResult Error(int status, string title) => Results.Json(new { message = title }, statusCode: status);
    internal sealed record ActiveInput(bool? Active);
    internal sealed record IncorporationInput(string? Code);
    internal sealed record AssignmentInput(string? Action, Guid? Destination);
}
