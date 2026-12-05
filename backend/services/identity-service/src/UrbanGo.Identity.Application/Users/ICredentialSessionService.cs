using UrbanGo.Identity.Domain.Entities;

namespace UrbanGo.Identity.Application.Users;

public sealed record SessionGrant(Guid UserId, Guid SessionId,
    string RefreshToken, DateTimeOffset RefreshExpiresAt);
public sealed record ResetDelivery(Guid UserId, string Email,
    string Token, DateTimeOffset ExpiresAt);
public sealed record RefreshRequest(string? RefreshToken);
public sealed record ForgotPasswordRequest(string? Email);
public sealed record ResetPasswordRequest(string? Email, string? Code, string? NewPassword);
public sealed record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);

public interface ICredentialSessionService
{
    Task<SessionGrant?> StartAsync(User user, CancellationToken ct);
    Task<SessionGrant?> RefreshAsync(string? token, CancellationToken ct);
    Task LogoutAsync(Guid userId, Guid sessionId, CancellationToken ct);
    Task<bool> LogoutByTokenAsync(string? token, Guid? expectedSessionId, CancellationToken ct);
    Task<bool> IsActiveAsync(Guid userId, Guid sessionId, CancellationToken ct);
    Task<ResetDelivery?> RequestResetAsync(string? email, CancellationToken ct);
    Task<bool> ResetAsync(string? email, string? code, string? newPassword, CancellationToken ct);
    Task<bool> ChangeAsync(Guid userId, string? currentPassword,
        string? newPassword, CancellationToken ct);
}
