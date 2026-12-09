using System.Security.Claims;
using UrbanGo.Identity.Application.Users;

namespace UrbanGo.Identity.Api;

public static class ProfileEndpoints
{
    private static Guid Actor(ClaimsPrincipal p) => Guid.Parse(p.FindFirst("sub")!.Value);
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
    }
}
