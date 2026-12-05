using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Identity.Application.Users;
using UrbanGo.Identity.Domain.Entities;
using UrbanGo.Identity.Infrastructure.Persistence;

namespace UrbanGo.Identity.Infrastructure.Security;

public sealed class CredentialSessionService(
    IdentityDbContext db, IPasswordHashService hasher, byte[] resetKey) : ICredentialSessionService
{
    private static string NewToken() => Convert.ToHexString(
        RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
    private static string Hash(string token) => Convert.ToHexString(
        SHA256.HashData(Encoding.UTF8.GetBytes(token)));
    private static bool ValidToken(string? token) => token is { Length: 64 } && token.All(Uri.IsHexDigit);
    private string ResetHash(Guid id, Guid userId, string code) => Convert.ToHexString(
        HMACSHA256.HashData(resetKey, Encoding.UTF8.GetBytes($"{id:N}:{userId:N}:{code}")));
    private static bool Enabled(User? user) => user is { IsActive: true, EmailVerified: true };

    // Every session or password mutation locks the same user row first.
    private async Task<User?> LockUserAsync(Guid id, CancellationToken ct)
    {
        var rows = await db.Users.FromSqlInterpolated(
            $"SELECT * FROM users WHERE \"Id\" = {id} FOR UPDATE")
            .AsNoTracking().ToListAsync(ct);
        return rows.SingleOrDefault();
    }
    private Task<int> RevokeAsync(Guid userId, DateTimeOffset now, CancellationToken ct) =>
        db.RefreshSessions.Where(x => x.UserId == userId && x.RevokedAt == null)
          .ExecuteUpdateAsync(s => s.SetProperty(x => x.RevokedAt, (DateTimeOffset?)now), ct);
    private Task<int> InvalidateResetsAsync(Guid userId, DateTimeOffset now, CancellationToken ct) =>
        db.PasswordResetTokens.Where(x => x.UserId == userId && x.UsedAt == null)
          .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedAt, (DateTimeOffset?)now), ct);
    private SessionGrant AddSession(Guid userId, Guid sessionId, DateTimeOffset now, DateTimeOffset expires)
    {
        var token = NewToken();
        db.RefreshSessions.Add(new RefreshSession(userId, sessionId, Hash(token), now, expires));
        return new SessionGrant(userId, sessionId, token, expires);
    }
    public async Task<SessionGrant?> StartAsync(User user, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var current = await LockUserAsync(user.Id, ct);
        if (!Enabled(current) || current!.PasswordHash != user.PasswordHash) return null;
        var now = DateTimeOffset.UtcNow;
        var grant = AddSession(user.Id, Guid.NewGuid(), now, now.AddDays(7));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return grant;
    }
    public async Task<SessionGrant?> RefreshAsync(string? token, CancellationToken ct)
    {
        if (!ValidToken(token)) return null;
        var hash = Hash(token!);
        var candidate = await db.RefreshSessions.AsNoTracking().SingleOrDefaultAsync(x => x.TokenHash == hash, ct);
        if (candidate is null) return null;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await LockUserAsync(candidate.UserId, ct);
        if (!Enabled(user)) return null;
        var row = await db.RefreshSessions.AsNoTracking().SingleOrDefaultAsync(x => x.Id == candidate.Id, ct);
        var now = DateTimeOffset.UtcNow;
        if (row is null || row.ExpiresAt <= now) return null;
        if (row.RevokedAt is not null)
        {
            // A reused rotated token invalidates its entire session family.
            await db.RefreshSessions.Where(x => x.SessionId == row.SessionId && x.UserId == row.UserId && x.RevokedAt == null)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.RevokedAt, (DateTimeOffset?)now), ct);
            await tx.CommitAsync(ct);
            return null;
        }
        await db.RefreshSessions.Where(x => x.Id == row.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.RevokedAt, (DateTimeOffset?)now), ct);
        var grant = AddSession(row.UserId, row.SessionId, now, row.ExpiresAt);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return grant;
    }
    public async Task LogoutAsync(Guid userId, Guid sessionId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (await LockUserAsync(userId, ct) is null) return;
        var now = DateTimeOffset.UtcNow;
        await db.RefreshSessions.Where(x => x.UserId == userId && x.SessionId == sessionId && x.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.RevokedAt, (DateTimeOffset?)now), ct);
        await tx.CommitAsync(ct);
    }
    public async Task<bool> LogoutByTokenAsync(string? token, Guid? expectedSessionId, CancellationToken ct)
    {
        if (!ValidToken(token)) return true;
        var hash = Hash(token!);
        var row = await db.RefreshSessions.AsNoTracking().SingleOrDefaultAsync(x => x.TokenHash == hash, ct);
        if (row is null) return true;
        if (expectedSessionId.HasValue && row.SessionId != expectedSessionId.Value) return false;
        await LogoutAsync(row.UserId, row.SessionId, ct);
        return true;
    }
    public Task<bool> IsActiveAsync(Guid userId, Guid sessionId, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        return db.RefreshSessions.AnyAsync(x => x.UserId == userId && x.SessionId == sessionId &&
            x.RevokedAt == null && x.ExpiresAt > now && db.Users.Any(u => u.Id == userId && u.IsActive && u.EmailVerified), ct);
    }
    public async Task<ResetDelivery?> RequestResetAsync(string? email, CancellationToken ct)
    {
        email = email?.Trim();
        if (string.IsNullOrWhiteSpace(email) || email.Length > 254) return null;
        var normalized = email.ToUpperInvariant();
        var candidate = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.NormalizedEmail == normalized, ct);
        if (candidate is null) return null;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await LockUserAsync(candidate.Id, ct);
        if (!Enabled(user)) return null;
        var now = DateTimeOffset.UtcNow;
        var cutoff = now.AddMinutes(-1);
        var hour = now.AddHours(-1);
        if (await db.PasswordResetTokens.AnyAsync(x => x.UserId == user!.Id && x.CreatedAt > cutoff, ct) ||
            await db.PasswordResetTokens.CountAsync(x => x.UserId == user!.Id && x.CreatedAt > hour, ct) >= 5) return null;
        await InvalidateResetsAsync(user!.Id, now, ct);
        var id = Guid.NewGuid();
        var token = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6", System.Globalization.CultureInfo.InvariantCulture);
        var row = new PasswordResetToken(id, user.Id, ResetHash(id, user.Id, token), now);
        db.PasswordResetTokens.Add(row);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return new ResetDelivery(user.Id, user.Email, token, row.ExpiresAt);
    }
    public async Task<bool> ResetAsync(string? email, string? code, string? newPassword, CancellationToken ct)
    {
        email = email?.Trim(); code = code?.Trim();
        if (string.IsNullOrWhiteSpace(email) || email.Length > 254 ||
            code is not { Length: 6 } || !code.All(c => c >= '0' && c <= '9') || !PasswordPolicy.IsValid(newPassword)) return false;
        var normalized = email.ToUpperInvariant();
        var candidate = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.NormalizedEmail == normalized, ct);
        if (candidate is null) return false;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await LockUserAsync(candidate.Id, ct);
        if (!Enabled(user) || user!.NormalizedEmail != normalized) return false;
        var now = DateTimeOffset.UtcNow;
        var row = await db.PasswordResetTokens.AsNoTracking().Where(x => x.UserId == user.Id && x.UsedAt == null)
            .OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync(ct);
        if (row is null || row.ExpiresAt <= now || row.FailedAttempts >= 5) return false;
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(row.TokenHash),
            Encoding.ASCII.GetBytes(ResetHash(row.Id, user.Id, code))))
        {
            await db.PasswordResetTokens.Where(x => x.Id == row.Id).ExecuteUpdateAsync(s => s
                .SetProperty(x => x.FailedAttempts, x => x.FailedAttempts + 1), ct);
            await tx.CommitAsync(ct);
            return false;
        }
        if (hasher.Verify(newPassword!, user.PasswordHash)) return false;
        await SetPasswordAsync(user.Id, newPassword!, now, ct);
        await tx.CommitAsync(ct);
        return true;
    }
    public async Task<bool> ChangeAsync(Guid userId, string? currentPassword, string? newPassword, CancellationToken ct)
    {
        if (!PasswordPolicy.CanAuthenticateWith(currentPassword) || !PasswordPolicy.IsValid(newPassword)) return false;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await LockUserAsync(userId, ct);
        if (!Enabled(user) || !hasher.Verify(currentPassword!, user!.PasswordHash) ||
            hasher.Verify(newPassword!, user.PasswordHash)) return false;
        await SetPasswordAsync(userId, newPassword!, DateTimeOffset.UtcNow, ct);
        await tx.CommitAsync(ct);
        return true;
    }
    private async Task SetPasswordAsync(Guid id, string password, DateTimeOffset now, CancellationToken ct)
    {
        var hash = hasher.Hash(password);
        await db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s
            .SetProperty(u => u.PasswordHash, hash).SetProperty(u => u.UpdatedAt, (DateTimeOffset?)now), ct);
        await InvalidateResetsAsync(id, now, ct);
        await RevokeAsync(id, now, ct);
    }
}
