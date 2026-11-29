namespace UrbanGo.Shared.Contracts.Events;

public sealed record PasswordResetRequestedV1(Guid EventId, DateTimeOffset OccurredAt,
    Guid UserId, string Email, string Token, DateTimeOffset ExpiresAt)
{
    public const string QueueName = "urbango.identity.password-reset.v1";
}
