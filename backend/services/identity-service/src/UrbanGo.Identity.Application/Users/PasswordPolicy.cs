namespace UrbanGo.Identity.Application.Users;

public static class PasswordPolicy
{
    // Local baseline only; expand with a maintained compromised-password blocklist.
    private static readonly HashSet<string> Common = new(StringComparer.OrdinalIgnoreCase)
    {
        "123456789012345", "1234567890123456", "12345678901234567890",
        "passwordpassword", "password123456789", "contraseña123456", "contrasena123456",
        "qwertyuiopasdfgh", "abcdefghijklmnop", "adminadminadmin", "letmeinletmeinletmein"
    };
    public static bool IsValid(string? value) => value is { Length: >= 15 and <= 128 }
        && !string.IsNullOrWhiteSpace(value) && !Common.Contains(value.Trim())
        && value.Distinct().Count() > 1;
    public const string Message = "La contraseña debe tener entre 15 y 128 caracteres y no ser común ni repetitiva.";
}
