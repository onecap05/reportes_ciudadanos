using UrbanGo.Identity.Application.Users;
using UrbanGo.Identity.Infrastructure.Security;
using UrbanGo.Shared.Contracts.Events;

namespace UrbanGo.Identity.Api;

public sealed class PasswordResetDispatcher(ICredentialSessionService sessions,
    PasswordResetPublisher publisher, ILogger<PasswordResetDispatcher> logger)
{
    public async Task SendAsync(string? email, CancellationToken ct)
    {
        try
        {
            var delivery = await sessions.RequestResetAsync(email, ct);
            if (delivery is null) return;
            await publisher.PublishAsync(new PasswordResetRequestedV1(Guid.NewGuid(),
                DateTimeOffset.UtcNow, delivery.UserId, delivery.Email, delivery.Token,
                delivery.ExpiresAt), ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex)
        {
            logger.LogWarning("Password reset could not be queued ({ErrorType}).", ex.GetType().Name);
        }
    }
}
