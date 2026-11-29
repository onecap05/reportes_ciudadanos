namespace UrbanGo.Identity.Domain.Entities;

public sealed class PasswordResetToken
{
    public Guid Id { get; private set; }
    public Guid UserId { get; private set; }
    public string TokenHash { get; private set; } = null!;
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset ExpiresAt { get; private set; }
    public DateTimeOffset? UsedAt { get; private set; }
    public int FailedAttempts { get; private set; }
    private PasswordResetToken() { }
    public PasswordResetToken(Guid id, Guid userId, string hash, DateTimeOffset now)
    {
        Id = id; UserId = userId; TokenHash = hash;
        CreatedAt = now; ExpiresAt = now.AddMinutes(10);
    }
}
