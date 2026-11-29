using Microsoft.EntityFrameworkCore;
using Npgsql;
using UrbanGo.Identity.Application.Users;
using UrbanGo.Identity.Domain.Entities;

namespace UrbanGo.Identity.Infrastructure.Persistence;

public sealed class UserRepository : IUserRepository
{
    private readonly IdentityDbContext _context;

    public UserRepository(IdentityDbContext context)
    {
        _context = context;
    }

    public async Task<bool> TryAddAsync(
        User user, CancellationToken ct)
    {
        _context.Users.Add(user);

        try
        {
            await _context.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException ex)
            when (ex.InnerException is PostgresException pg &&
                  pg.SqlState == PostgresErrorCodes.UniqueViolation &&
                  pg.ConstraintName == "IX_users_NormalizedEmail")
        {
            _context.Entry(user).State = EntityState.Detached;
            return false;
        }
    }

    public async Task<User?> FindByEmailAsync(
        string normalizedEmail,
        CancellationToken ct)
    {
        return await _context.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(
                u => u.NormalizedEmail == normalizedEmail,
                ct);
    }
}