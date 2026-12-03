using System.Text;

namespace UrbanGo.Identity.Application.Users;

public static class PasswordPolicy
{
    private const int MinLength = 6;
    private const int MaxLength = 128;

    public static bool IsValid(string? value) => Validate(value) is null;

    // Existing credentials can be used without checking the rules for new passwords.
    public static bool CanAuthenticateWith(string? value) =>
        value is { Length: > 0 and <= MaxLength * 2 } && value.EnumerateRunes().Count() <= MaxLength;

    public static string? Validate(string? value)
    {
        if (string.IsNullOrEmpty(value)) return "Escribe una contraseña.";
        if (!CanAuthenticateWith(value)) return "La contraseña debe tener como máximo 128 caracteres.";

        var characters = value.EnumerateRunes();
        if (characters.Count() < MinLength) return "La contraseña debe tener al menos 6 caracteres.";
        if (!characters.Any(Rune.IsLetter)) return "La contraseña debe contener al menos una letra.";
        if (!characters.Any(Rune.IsDigit)) return "La contraseña debe contener al menos un número.";
        return null;
    }
}
