using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using UrbanGo.Shared.Contracts.Events;
using UrbanGo.Shared.Contracts.Security;

static void Check(bool ok, string name)
{
    if (!ok) throw new Exception("FAIL " + name);
    Console.WriteLine("OK " + name);
}
static void InvalidKey(string? key)
{
    try { _ = new MailRequestProtector(key); }
    catch (InvalidOperationException) { return; }
    throw new Exception("FAIL accepted invalid key");
}
var protector = new MailRequestProtector(Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)));
var other = new MailRequestProtector(Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)));
var now = DateTimeOffset.UtcNow;
var verification = new EmailVerificationRequestedV1(Guid.NewGuid(), now, Guid.NewGuid(), "synthetic@example.test", "012345", now.AddMinutes(10));
var reset = new PasswordResetRequestedV1(Guid.NewGuid(), now, Guid.NewGuid(), "synthetic@example.test", "098765", now.AddMinutes(10));
var vq = MailRequestProtector.VerificationQueue;
var rq = MailRequestProtector.ResetQueue;
var v = protector.Protect(verification, vq);
var r = protector.Protect(reset, rq);
Check(protector.Unprotect<EmailVerificationRequestedV1>(v, vq) == verification, "verification round trip");
Check(protector.Unprotect<PasswordResetRequestedV1>(r, rq) == reset, "reset round trip");
Check(!v.SequenceEqual(protector.Protect(verification, vq)), "fresh randomized envelope");
Check(!Encoding.UTF8.GetString(v).Contains(verification.Email) && !Encoding.UTF8.GetString(v).Contains(verification.Token), "no plaintext verification data");
Check(!Encoding.UTF8.GetString(r).Contains(reset.Email) && !Encoding.UTF8.GetString(r).Contains(reset.Token), "no plaintext reset data");
Check(other.Unprotect<EmailVerificationRequestedV1>(v, vq) is null, "wrong key rejected");
Check(protector.Unprotect<EmailVerificationRequestedV1>(v, rq) is null, "wrong queue rejected");
foreach (var index in new[] { 0, 1, 13, 29 })
{
    var changed = (byte[])v.Clone(); changed[index] ^= 1;
    Check(protector.Unprotect<EmailVerificationRequestedV1>(changed, vq) is null, "modified envelope rejected: " + index);
}
Check(protector.Unprotect<EmailVerificationRequestedV1>(v[..20], vq) is null, "truncated envelope rejected");
Check(protector.Unprotect<EmailVerificationRequestedV1>(JsonSerializer.SerializeToUtf8Bytes(verification), vq) is null, "legacy plaintext rejected");
InvalidKey(null); InvalidKey("invalid!"); InvalidKey(Convert.ToBase64String(new byte[16]));
Console.WriteLine("OK invalid keys rejected");
