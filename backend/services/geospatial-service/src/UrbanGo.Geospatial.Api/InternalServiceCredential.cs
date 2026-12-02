using System.Security.Cryptography;
using System.Text;

namespace UrbanGo.Geospatial.Api;

internal sealed class InternalServiceCredential
{
    private const string Header = "X-UrbanGo-Geospatial-Token";
    private readonly byte[]? expectedHash;

    public InternalServiceCredential(string? token)
    {
        if (string.IsNullOrEmpty(token))
            return;
        if (!IsToken(token))
            throw new InvalidOperationException("La credencial interna de Geospatial tiene un formato inválido.");
        expectedHash = Hash(token);
    }

    public bool Allows(IHeaderDictionary headers) =>
        expectedHash is not null && headers.TryGetValue(Header, out var values) && values.Count == 1 &&
        values[0] is { } token && IsToken(token) &&
        CryptographicOperations.FixedTimeEquals(expectedHash, Hash(token));

    private static bool IsToken(string token) =>
        token.Length is >= 32 and <= 128 && token.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');

    private static byte[] Hash(string token) => SHA256.HashData(Encoding.ASCII.GetBytes(token));
}
