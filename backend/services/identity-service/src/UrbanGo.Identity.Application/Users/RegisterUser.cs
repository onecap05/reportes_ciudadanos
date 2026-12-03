using System.Net.Mail;
using UrbanGo.Identity.Domain.Entities;

namespace UrbanGo.Identity.Application.Users;

public sealed record RegisterUserRequest(
    string? Name,
    string? Surname,
    string? Email,
    string? Password);

public interface IUserRepository
{
    Task<bool> TryAddAsync(
        User user, CancellationToken ct);

    Task<User?> FindByEmailAsync(
        string normalizedEmail, CancellationToken ct);
}

public interface IPasswordHashService
{
    string Hash(string password);

    bool Verify(string password, string passwordHash);
}

public sealed class RegisterUser
{
    private readonly IUserRepository _repository;
    private readonly IPasswordHashService _hasher;

    public RegisterUser(
        IUserRepository repository,
        IPasswordHashService hasher)
    {
        _repository = repository;
        _hasher = hasher;
    }

    public static Dictionary<string, string[]> Validate(
        RegisterUserRequest request)
    {
        var errors = new Dictionary<string, string[]>();

        if (string.IsNullOrWhiteSpace(request.Name) ||
            request.Name.Trim().Length > 100)
            errors["name"] = ["Ingresa un nombre válido."];

        if (string.IsNullOrWhiteSpace(request.Surname) ||
            request.Surname.Trim().Length > 150)
            errors["surname"] = ["Ingresa apellidos válidos."];

        var email = request.Email?.Trim() ?? "";

        if (email.Length > 254 ||
            !MailAddress.TryCreate(email, out var address) ||
            !string.Equals(address.Address, email,
                StringComparison.OrdinalIgnoreCase) ||
            email.ToUpperInvariant().Length > 254)
            errors["email"] = ["Ingresa un correo válido."];

        if (PasswordPolicy.Validate(request.Password) is { } passwordError)
            errors["password"] = [passwordError];

        return errors;
    }

    public async Task<User?> ExecuteAsync(
        RegisterUserRequest request,
        CancellationToken ct)
    {
        var user = new User(
            request.Name!,
            request.Surname!,
            request.Email!,
            _hasher.Hash(request.Password!));

        return await _repository.TryAddAsync(user, ct) ? user : null;
    }
}
