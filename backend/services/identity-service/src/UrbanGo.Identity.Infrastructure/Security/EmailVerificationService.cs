using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Identity.Application.Users;
using UrbanGo.Identity.Domain.Entities;
using UrbanGo.Identity.Infrastructure.Persistence;

namespace UrbanGo.Identity.Infrastructure.Security;

public sealed class EmailVerificationService(IdentityDbContext db, byte[] verificationKey)
    : IEmailVerificationService
{
    private string Hash(Guid id, Guid userId, string code) => Convert.ToHexString(
        HMACSHA256.HashData(verificationKey, Encoding.UTF8.GetBytes($"{id:N}:{userId:N}:{code}")));

    // Serialize issuance and consumption with the same user row lock.
    private async Task<User?> LockUserAsync(Guid id, CancellationToken ct)
    {
        var rows = await db.Users.FromSqlInterpolated(
            $"SELECT * FROM users WHERE \"Id\" = {id} FOR UPDATE")
            .AsNoTracking().ToListAsync(ct);
        return rows.SingleOrDefault();
    }

    public async Task<VerificationCode?> GenerateAsync(Guid userId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await LockUserAsync(userId, ct);
        if (user is not { IsActive: true, EmailVerified: false }) return null;
        var now = DateTimeOffset.UtcNow;
        var minute = now.AddMinutes(-1);
        var hour = now.AddHours(-1);
        if (await db.EmailVerificationTokens.AnyAsync(t => t.UserId == userId && t.CreatedAt > minute, ct) ||
            await db.EmailVerificationTokens.CountAsync(t => t.UserId == userId && t.CreatedAt > hour, ct) >= 5)
            return null;
        await db.EmailVerificationTokens.Where(t => t.UserId == userId && t.UsedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.UsedAt, (DateTimeOffset?)now), ct);
        var id = Guid.NewGuid();
        string code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6", CultureInfo.InvariantCulture);
        var row = new EmailVerificationToken(id, userId, Hash(id, userId, code), now);
        db.EmailVerificationTokens.Add(row);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return new VerificationCode(code, row.ExpiresAt);
    }

    public async Task<bool> VerifyAsync(string? email, string? code, CancellationToken ct)
    {
        email = email?.Trim();
        code = code?.Trim();
        if (string.IsNullOrWhiteSpace(email) || email.Length > 254 ||
            code is not { Length: 6 } || !code.All(c => c >= '0' && c <= '9')) return false;
        var normalized = email.ToUpperInvariant();
        var candidate = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.NormalizedEmail == normalized, ct);
        if (candidate is null) return false;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await LockUserAsync(candidate.Id, ct);
        if (user is not { IsActive: true, EmailVerified: false } || user.NormalizedEmail != normalized) return false;
        var now = DateTimeOffset.UtcNow;
        var row = await db.EmailVerificationTokens.Where(t => t.UserId == user.Id && t.UsedAt == null)
            .OrderByDescending(t => t.CreatedAt).FirstOrDefaultAsync(ct);
        if (row is null || row.ExpiresAt <= now || row.FailedAttempts >= 5) return false;
        var expected = Encoding.ASCII.GetBytes(row.TokenHash);
        var supplied = Encoding.ASCII.GetBytes(Hash(row.Id, user.Id, code));
        if (!CryptographicOperations.FixedTimeEquals(expected, supplied))
        {
            row.RegisterFailure(now);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return false;
        }
        var updated = await db.Users.Where(u => u.Id == user.Id && u.IsActive && !u.EmailVerified)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.EmailVerified, true)
                .SetProperty(u => u.UpdatedAt, (DateTimeOffset?)now), ct);
        if (updated != 1) return false;
        row.MarkAsUsed(now);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return true;
    }
}
