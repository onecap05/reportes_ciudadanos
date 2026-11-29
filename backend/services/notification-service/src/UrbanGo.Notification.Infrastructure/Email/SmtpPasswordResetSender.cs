using System.Net;
using System.Net.Mail;
using UrbanGo.Shared.Contracts.Events;

namespace UrbanGo.Notification.Infrastructure.Email;

public sealed class SmtpPasswordResetSender(
    string host, int port, bool tls, string from,
    string? username, string? password)
{
    public async Task SendAsync(PasswordResetRequestedV1 request, CancellationToken ct)
    {
        using var message = new MailMessage(from, request.Email)
        {
            Subject = "UrbanGo - Recupera tu contrasena",
            Body = $"Solicitaste recuperar tu contrasena de UrbanGo.\n\nTu código de recuperación es:\n{request.Token}\n\nCaduca 10 minutos después de solicitarlo. Tienes cinco intentos. Si no solicitaste este cambio, ignora el mensaje.",
            IsBodyHtml = false
        };
        using var smtp = new SmtpClient(host, port)
        {
            EnableSsl = tls,
            UseDefaultCredentials = false
        };
        if (!string.IsNullOrWhiteSpace(username))
            smtp.Credentials = new NetworkCredential(username, password);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(15));
        await smtp.SendMailAsync(message, timeout.Token);
    }
}
