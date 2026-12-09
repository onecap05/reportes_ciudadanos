namespace UrbanGo.Identity.Application.Users;

public sealed record MunicipalRole(Guid MunicipalityId, string Role);
public sealed record UserProfile(Guid Id, string Name, string Surname, string Email,
    bool EmailVerified, Guid? PreferredMunicipalityId, bool Updates, MunicipalRole[] MunicipalRoles,
    bool SystemAdmin = false);
public sealed record UpdateProfileRequest(string? Name, string? Surname,
    Guid? PreferredMunicipalityId, bool? Updates);
public sealed record StaffMember(Guid UserId, string Name, string Surname, string Email, string Role);
public sealed record GrantRoleRequest(string? Email, string? Role);
public enum RoleChangeResult { Success, Forbidden, Invalid, NotFound, LastAdministrator }
public interface IProfileService
{
    Task<UserProfile?> GetAsync(Guid userId, CancellationToken ct);
    Task<bool> UpdateAsync(Guid userId, UpdateProfileRequest request, CancellationToken ct);
    Task<MunicipalRole[]> AccessAsync(Guid userId, Guid municipalityId, CancellationToken ct);
    Task<StaffMember[]?> StaffAsync(Guid actor, Guid municipalityId, CancellationToken ct);
    Task<RoleChangeResult> GrantAsync(Guid actor, Guid municipalityId, GrantRoleRequest request, CancellationToken ct);
    Task<RoleChangeResult> RevokeAsync(Guid actor, Guid municipalityId, Guid target, string role, CancellationToken ct);
}
