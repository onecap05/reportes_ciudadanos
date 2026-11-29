using System.Security.Claims;
using UrbanGo.Identity.Application.Users;

namespace UrbanGo.Identity.Api;

public static class ProfileEndpoints
{
    private static Guid Actor(ClaimsPrincipal p) => Guid.Parse(p.FindFirst("sub")!.Value);
    private static IResult ChangeResult(RoleChangeResult result) => result switch
    {
        RoleChangeResult.Success => Results.NoContent(),
        RoleChangeResult.Forbidden => Results.StatusCode(403),
        RoleChangeResult.NotFound => Results.NotFound(new { message = "Cuenta verificada o rol no encontrado." }),
        RoleChangeResult.LastAdministrator => Results.Conflict(new { message = "No se puede retirar al ultimo administrador activo." }),
        _ => Results.BadRequest(new { message = "Datos o rol invalidos." })
    };
    public static void MapProfileEndpoints(this WebApplication app)
    {
        app.MapGet("/me", async (ClaimsPrincipal principal, IProfileService profiles, CancellationToken ct) =>
        {
            var profile = await profiles.GetAsync(Actor(principal), ct);
            return profile is null ? Results.Unauthorized() : Results.Ok(profile);
        }).RequireAuthorization();

        app.MapPut("/me", async (UpdateProfileRequest request, ClaimsPrincipal principal,
            IProfileService profiles, CancellationToken ct) =>
        {
            if (!await profiles.UpdateAsync(Actor(principal), request, ct))
                return Results.BadRequest(new { message = "Datos del perfil invalidos." });
            return Results.Ok(await profiles.GetAsync(Actor(principal), ct));
        }).RequireAuthorization();

        var municipal = app.MapGroup("/municipalities/{municipalityId:guid}").RequireAuthorization();
        municipal.MapGet("/access", async (Guid municipalityId, ClaimsPrincipal principal,
            IProfileService profiles, CancellationToken ct) =>
        {
            var roles = await profiles.AccessAsync(Actor(principal), municipalityId, ct);
            return roles.Length == 0 ? Results.StatusCode(403) : Results.Ok(new { municipalityId, roles });
        });
        municipal.MapGet("/staff", async (Guid municipalityId, ClaimsPrincipal principal,
            IProfileService profiles, CancellationToken ct) =>
        {
            var staff = await profiles.StaffAsync(Actor(principal), municipalityId, ct);
            return staff is null ? Results.StatusCode(403) : Results.Ok(staff);
        });
        municipal.MapPost("/staff", async (Guid municipalityId, GrantRoleRequest request, ClaimsPrincipal principal,
            IProfileService profiles, ILoggerFactory logs, CancellationToken ct) =>
        {
            var actor = Actor(principal);
            var result = await profiles.GrantAsync(actor, municipalityId, request, ct);
            logs.CreateLogger("MunicipalAuthorization").LogInformation(
                "Role grant: actor {ActorId}, municipality {MunicipalityId}, outcome {Outcome}", actor, municipalityId, result);
            return ChangeResult(result);
        }).RequireRateLimiting("credentials");
        municipal.MapDelete("/staff/{userId:guid}/roles/{role}", async (Guid municipalityId, Guid userId, string role,
            ClaimsPrincipal principal, IProfileService profiles, ILoggerFactory logs, CancellationToken ct) =>
        {
            var actor = Actor(principal);
            var result = await profiles.RevokeAsync(actor, municipalityId, userId, role, ct);
            logs.CreateLogger("MunicipalAuthorization").LogInformation(
                "Role revoke: actor {ActorId}, municipality {MunicipalityId}, target {TargetId}, outcome {Outcome}",
                actor, municipalityId, userId, result);
            return ChangeResult(result);
        }).RequireRateLimiting("credentials");
    }
}
