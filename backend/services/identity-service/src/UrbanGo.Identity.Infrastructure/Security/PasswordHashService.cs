using System.Security.Cryptography;
using UrbanGo.Identity.Application.Users;

namespace UrbanGo.Identity.Infrastructure.Security;

public sealed class PasswordHashService : IPasswordHashService
{
    private const int Iterations = 600_000;

    public string Hash(string password)
    {
        byte[] salt = RandomNumberGenerator.GetBytes(16);

        byte[] hash = Rfc2898DeriveBytes.Pbkdf2(
            password, salt, Iterations,
            HashAlgorithmName.SHA256, 32);

        return $"pbkdf2-sha256${Iterations}$" +
               $"{Convert.ToBase64String(salt)}$" +
               $"{Convert.ToBase64String(hash)}";
    }

    public bool Verify(string password, string passwordHash)
    {
        var parts = passwordHash.Split('$');

        if (parts.Length != 4 ||
            parts[0] != "pbkdf2-sha256" ||
            !int.TryParse(parts[1], out int iterations) ||
            iterations != Iterations)
        {
            return false;
        }

        try
        {
            byte[] salt = Convert.FromBase64String(parts[2]);
            byte[] expected = Convert.FromBase64String(parts[3]);

            if (salt.Length != 16 || expected.Length != 32)
                return false;

            byte[] actual = Rfc2898DeriveBytes.Pbkdf2(
                password, salt, iterations,
                HashAlgorithmName.SHA256, expected.Length);

            return CryptographicOperations.FixedTimeEquals(
                actual, expected);
        }
        catch (FormatException)
        {
            return false;
        }
    }
}