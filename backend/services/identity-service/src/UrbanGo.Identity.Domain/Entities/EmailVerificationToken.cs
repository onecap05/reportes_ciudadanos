namespace UrbanGo.Identity.Domain.Entities;

public class EmailVerificationToken
{
    public Guid Id { get; private set; }
    public Guid UserId { get; private set; }
    public string TokenHash { get; private set; } = null!;
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset ExpiresAt { get; private set; }
    public DateTimeOffset? UsedAt { get; private set; }
    public int FailedAttempts { get; private set; }

    private EmailVerificationToken() { }

    public EmailVerificationToken(Guid id, Guid userId, string hash, DateTimeOffset now)
    {
        Id = id;
        UserId = userId;
        TokenHash = hash;
        CreatedAt = now;
        ExpiresAt = now.AddMinutes(10);
    }

    public void RegisterFailure(DateTimeOffset now)
    {
        FailedAttempts++;
        if (FailedAttempts >= 5) UsedAt = now;
    }

    public void MarkAsUsed(DateTimeOffset now) => UsedAt = now;
}
