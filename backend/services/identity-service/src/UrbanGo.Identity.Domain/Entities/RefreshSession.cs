namespace UrbanGo.Identity.Domain.Entities;

public sealed class RefreshSession
{
    public Guid Id { get; private set; }
    public Guid SessionId { get; private set; }
    public Guid UserId { get; private set; }
    public string TokenHash { get; private set; } = null!;
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset ExpiresAt { get; private set; }
    public DateTimeOffset? RevokedAt { get; private set; }
    private RefreshSession() { }
    public RefreshSession(Guid userId, Guid sessionId, string hash,
        DateTimeOffset now, DateTimeOffset expiresAt)
    {
        Id = Guid.NewGuid(); UserId = userId; SessionId = sessionId;
        TokenHash = hash; CreatedAt = now; ExpiresAt = expiresAt;
    }
}
