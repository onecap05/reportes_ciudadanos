namespace UrbanGo.Identity.Application.Users;

public sealed record VerificationCode(string Code, DateTimeOffset ExpiresAt);
public interface IEmailVerificationService
{
    Task<VerificationCode?> GenerateAsync(Guid userId, CancellationToken ct);
    Task<bool> VerifyAsync(string? email, string? code, CancellationToken ct);
}
public sealed record VerifyEmailRequest(string? Email, string? Code);
