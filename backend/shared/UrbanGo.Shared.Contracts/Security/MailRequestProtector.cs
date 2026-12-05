using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace UrbanGo.Shared.Contracts.Security;

// Binary envelope: version (1), random nonce (12), authentication tag (16), ciphertext.
// The destination queue is authenticated as associated data.
public sealed class MailRequestProtector
{
    public const string VerificationQueue = "urbango.identity.email-verification.v2";
    public const string ResetQueue = "urbango.identity.password-reset.v2";
    private const int HeaderSize = 29;
    private const int MaxPayload = 16384;
    private readonly byte[] key;

    public MailRequestProtector(string? encodedKey)
    {
        if (string.IsNullOrWhiteSpace(encodedKey))
            throw new InvalidOperationException("MailProtection:Key is required.");
        try { key = Convert.FromBase64String(encodedKey); }
        catch (FormatException) { throw new InvalidOperationException("MailProtection:Key must be valid Base64."); }
        if (key.Length != 32)
            throw new InvalidOperationException("MailProtection:Key must contain 32 bytes.");
    }

    public byte[] Protect<T>(T message, string queue) where T : class
    {
        var plaintext = JsonSerializer.SerializeToUtf8Bytes(message);
        try
        {
            if (plaintext.Length > MaxPayload) throw new InvalidOperationException("Mail request too large.");
            var envelope = new byte[HeaderSize + plaintext.Length];
            envelope[0] = 2;
            RandomNumberGenerator.Fill(envelope.AsSpan(1, 12));
            using var aes = new AesGcm(key, 16);
            aes.Encrypt(envelope.AsSpan(1, 12), plaintext, envelope.AsSpan(HeaderSize),
                envelope.AsSpan(13, 16), AssociatedData(queue));
            return envelope;
        }
        finally { CryptographicOperations.ZeroMemory(plaintext); }
    }

    public T? Unprotect<T>(ReadOnlySpan<byte> envelope, string queue) where T : class
    {
        if (envelope.Length <= HeaderSize || envelope.Length > HeaderSize + MaxPayload || envelope[0] != 2)
            return null;
        var plaintext = new byte[envelope.Length - HeaderSize];
        try
        {
            using var aes = new AesGcm(key, 16);
            aes.Decrypt(envelope.Slice(1, 12), envelope[HeaderSize..], envelope.Slice(13, 16),
                plaintext, AssociatedData(queue));
            return JsonSerializer.Deserialize<T>(plaintext);
        }
        catch (CryptographicException) { return null; }
        catch (JsonException) { return null; }
        finally { CryptographicOperations.ZeroMemory(plaintext); }
    }

    private static byte[] AssociatedData(string queue) => Encoding.UTF8.GetBytes("UrbanGo/mail/v2:" + queue);
}
