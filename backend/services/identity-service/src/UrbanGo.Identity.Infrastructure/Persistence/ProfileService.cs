using Microsoft.EntityFrameworkCore;
using UrbanGo.Identity.Application.Users;
using UrbanGo.Identity.Domain.Entities;

namespace UrbanGo.Identity.Infrastructure.Persistence;

public sealed class ProfileService(IdentityDbContext db) : IProfileService
{
    private IQueryable<User> EnabledUsers => db.Users.Where(u => u.IsActive && u.EmailVerified);
    private Task<bool> IsAdminAsync(Guid actor, Guid municipalityId, CancellationToken ct) =>
        db.MunicipalRoles.AnyAsync(r => r.UserId == actor && r.MunicipalityId == municipalityId &&
            r.Role == "municipal" && !r.IsSuspended && EnabledUsers.Any(u => u.Id == actor), ct);

    public async Task<UserProfile?> GetAsync(Guid userId, CancellationToken ct)
    {
        var user = await EnabledUsers.AsNoTracking().SingleOrDefaultAsync(u => u.Id == userId, ct);
        if (user is null) return null;
        var roles = await db.MunicipalRoles.AsNoTracking().Where(r => r.UserId == userId && !r.IsSuspended)
            .Select(r => new MunicipalRole(r.MunicipalityId, r.Role)).ToArrayAsync(ct);
        return new UserProfile(user.Id, user.Name, user.Surname, user.Email,
            user.EmailVerified, user.PreferredMunicipalityId, user.Updates, roles,
            await db.SystemAdministrators.AnyAsync(r => r.UserId == userId, ct));
    }

    public async Task<bool> UpdateAsync(Guid userId, UpdateProfileRequest request, CancellationToken ct)
    {
        var name = request.Name?.Trim();
        var surname = request.Surname?.Trim();
        if (string.IsNullOrWhiteSpace(name) || name.Length > 100 ||
            string.IsNullOrWhiteSpace(surname) || surname.Length > 150 ||
            request.PreferredMunicipalityId == Guid.Empty || request.Updates is null) return false;
        var now = DateTimeOffset.UtcNow;
        return await EnabledUsers.Where(u => u.Id == userId).ExecuteUpdateAsync(s => s
            .SetProperty(u => u.Name, name).SetProperty(u => u.Surname, surname)
            .SetProperty(u => u.PreferredMunicipalityId, request.PreferredMunicipalityId)
            .SetProperty(u => u.Updates, request.Updates.Value)
            .SetProperty(u => u.UpdatedAt, (DateTimeOffset?)now), ct) == 1;
    }

    public Task<MunicipalRole[]> AccessAsync(Guid userId, Guid municipalityId, CancellationToken ct) =>
        db.MunicipalRoles.AsNoTracking().Where(r => r.UserId == userId && r.MunicipalityId == municipalityId && !r.IsSuspended &&
            EnabledUsers.Any(u => u.Id == userId))
            .Select(r => new MunicipalRole(r.MunicipalityId, r.Role)).ToArrayAsync(ct);

    public async Task<StaffMember[]?> StaffAsync(Guid actor, Guid municipalityId, CancellationToken ct)
    {
        // Check the scope in the same query that reads personal information.
        var allowed = await IsAdminAsync(actor, municipalityId, ct);
        if (!allowed) return null;
        return await (from r in db.MunicipalRoles.AsNoTracking()
            join u in EnabledUsers.AsNoTracking() on r.UserId equals u.Id
            where r.MunicipalityId == municipalityId && r.Role == "worker" && db.MunicipalRoles.Any(a =>
                a.UserId == actor && a.MunicipalityId == municipalityId && a.Role == "municipal" && !a.IsSuspended &&
                EnabledUsers.Any(x => x.Id == actor))
            orderby u.Surname, u.Name, r.Role
            select new StaffMember(u.Id, u.Name, u.Surname, u.Email, r.Role, r.IsSuspended)).ToArrayAsync(ct);
    }
}
