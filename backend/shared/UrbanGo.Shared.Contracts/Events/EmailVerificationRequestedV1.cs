namespace UrbanGo.Shared.Contracts.Events;

public sealed record EmailVerificationRequestedV1(
    Guid EventId,
    DateTimeOffset OccurredAt,
    Guid UserId,
    string Email,
    string Token,
    DateTimeOffset ExpiresAt)
{
    public const string QueueName =
        "urbango.identity.email-verification.v1";
}