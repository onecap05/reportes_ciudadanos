using System.Net.Mail;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Text.RegularExpressions;

namespace UrbanGo.Notification.Api;

internal static class SmtpDiagnostics
{
    public static string Describe(Exception exception)
    {
        var result = new List<string>();
        for (Exception? error = exception; error is not null; error = error.InnerException)
        {
            result.Add(error.GetType().Name);
            if (error is SmtpException smtp)
            {
                result.Add($"SMTP status={(int)smtp.StatusCode}");
                // Only numeric enhanced SMTP codes, never the message, addresses or credentials.
                foreach (Match match in Regex.Matches(smtp.Message, @"(?<![\d.])[245]\.\d{1,3}\.\d{1,3}(?![\d.])"))
                    result.Add($"enhanced={match.Value}");
            }
            if (error is SocketException socket)
                result.Add($"socket={socket.SocketErrorCode}");
            if (error is AuthenticationException)
                result.Add("TLS authentication failed");
            if (error is OperationCanceledException or TimeoutException)
                result.Add("timeout or cancellation");
        }
        return string.Join("; ", result.Distinct());
    }
}
