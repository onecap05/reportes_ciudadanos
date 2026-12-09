using System.Collections.Concurrent;
using Microsoft.AspNetCore.Http.Features;
using UrbanGo.Notification.Infrastructure.Email;
using UrbanGo.Shared.Contracts.Security;

namespace UrbanGo.Notification.Api;

internal sealed class PersonnelInvitationDelivery
{
    private readonly ConcurrentDictionary<Guid, DateTimeOffset> recent = new();

    public async Task<IResult> Send(HttpContext context, MailRequestProtector protector, SmtpVerificationSender sender,
        ILogger<PersonnelInvitationDelivery> logs, CancellationToken ct)
    {
        var request = context.Request;
        if (context.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limit)
            limit.MaxRequestBodySize = 4096;
        if (request.ContentLength is not (> 29 and <= 4096) || request.ContentType != "application/octet-stream")
            return Results.BadRequest();
        var bytes = new byte[(int)request.ContentLength.Value];
        await request.Body.ReadExactlyAsync(bytes, ct);
        var invitation = protector.Unprotect<PersonnelInvitationMail>(bytes, PersonnelInvitationMail.Purpose);
        var now = DateTimeOffset.UtcNow;
        if (invitation is null || invitation.Id == Guid.Empty || invitation.IssuedAt < now.AddMinutes(-1) ||
            invitation.IssuedAt > now.AddSeconds(10))
            return Results.Unauthorized();
        foreach (var pair in recent)
            if (pair.Value < now.AddMinutes(-2)) recent.TryRemove(pair.Key, out _);
        if (!recent.TryAdd(invitation.Id, now)) return Results.Conflict();
        try
        {
            await sender.SendInvitationAsync(invitation, ct);
            return Results.NoContent();
        }
        catch (Exception error) when (!ct.IsCancellationRequested)
        {
            logs.LogWarning("Invitation SMTP delivery failed: {ErrorType}", error.GetType().Name);
            return Results.StatusCode(503);
        }
    }
}
