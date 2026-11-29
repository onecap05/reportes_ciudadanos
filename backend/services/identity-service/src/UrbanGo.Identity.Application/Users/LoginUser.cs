using UrbanGo.Identity.Domain.Entities;

namespace UrbanGo.Identity.Application.Users;

public sealed record LoginUserRequest(
    string? Email,
    string? Password);

public sealed class LoginUser
{
    private readonly IUserRepository _repository;
    private readonly IPasswordHashService _hasher;

    public LoginUser(
        IUserRepository repository,
        IPasswordHashService hasher)
    {
        _repository = repository;
        _hasher = hasher;
    }

    public async Task<User?> ExecuteAsync(
        LoginUserRequest request,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Email) ||
            request.Email.Length > 254 ||
            string.IsNullOrEmpty(request.Password) ||
            request.Password.Length > 128)
        {
            return null;
        }

        var user = await _repository.FindByEmailAsync(
            request.Email.Trim().ToUpperInvariant(), ct);

        if (user is null)
        {
            _hasher.Hash(request.Password);
            return null;
        }

        bool validPassword = _hasher.Verify(
            request.Password, user.PasswordHash);

        if (!validPassword ||
            !user.IsActive ||
            !user.EmailVerified)
        {
            return null;
        }

        return user;
    }
}