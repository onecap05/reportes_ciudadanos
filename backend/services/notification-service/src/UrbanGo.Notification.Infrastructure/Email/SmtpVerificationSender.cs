using System.Net;
using System.Net.Mail;
using UrbanGo.Shared.Contracts.Events;
using UrbanGo.Shared.Contracts.Security;

namespace UrbanGo.Notification.Infrastructure.Email;

public sealed class SmtpVerificationSender(
    string host, int port, bool tls, string from,
    string? username, string? password)
{
    public async Task SendAsync(EmailVerificationRequestedV1 request, CancellationToken ct)
    {
        using var message = new MailMessage(from, request.Email)
        {
            Subject = "UrbanGo - Verifica tu correo",
            Body = $"Bienvenido a UrbanGo.\n\nTu código de verificación de seis dígitos es:\n{request.Token}\n\nCaduca 10 minutos después de solicitarlo. No compartas este código. Si no creaste esta cuenta, ignora el mensaje.",
            IsBodyHtml = false
        };
        await SendAsync(message, ct);
    }

    public async Task SendInvitationAsync(PersonnelInvitationMail invitation, CancellationToken ct)
    {
        using var message = new MailMessage(from, invitation.Email)
        {
            Subject = "UrbanGo - Invitación de personal",
            Body = $"Abre este enlace para aceptar tu invitación con una cuenta UrbanGo verificada:\n\n{invitation.Link}\n\nEl enlace es personal, caduca en 48 horas y solo puede utilizarse una vez.",
            IsBodyHtml = false
        };
        await SendAsync(message, ct);
    }

    private async Task SendAsync(MailMessage message, CancellationToken ct)
    {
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
