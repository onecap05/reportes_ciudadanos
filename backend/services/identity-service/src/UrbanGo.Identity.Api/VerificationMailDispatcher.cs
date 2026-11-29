using UrbanGo.Identity.Application.Users;
using UrbanGo.Identity.Domain.Entities;
using UrbanGo.Identity.Infrastructure.Security;
using UrbanGo.Shared.Contracts.Events;

namespace UrbanGo.Identity.Api;

public sealed record ResendVerificationRequest(string? Email);

public sealed class VerificationMailDispatcher(
    IEmailVerificationService verification,
    VerificationEmailPublisher publisher,
    ILogger<VerificationMailDispatcher> logger)
{
    public async Task SendAsync(User user, CancellationToken ct)
    {
        try
        {
            var code = await verification.GenerateAsync(user.Id, ct);
            if (code is null)
            {
                logger.LogInformation("Verification code not issued (account state or resend limit).");
                return;
            }
            var now = DateTimeOffset.UtcNow;
            var message = new EmailVerificationRequestedV1(
                Guid.NewGuid(), now, user.Id, user.Email, code.Code,
                code.ExpiresAt);
            await publisher.PublishAsync(message, ct);
            logger.LogInformation("Verification request queued. Event {EventId}", message.EventId);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            // No payloads, tokens, email addresses or connection secrets in logs.
            logger.LogWarning("Verification delivery could not be queued: {ErrorType}. Resend is available.", ex.GetType().Name);
        }
    }
}
