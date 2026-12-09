using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Identity.Domain.Entities;
using UrbanGo.Identity.Infrastructure.Persistence;
using UrbanGo.Shared.Contracts.Security;
using static UrbanGo.Identity.Api.SystemAdministrationEndpoints;

namespace UrbanGo.Identity.Api;

internal static class PersonnelInvitationEndpoints
{
    internal static void MapPersonnelInvitations(this WebApplication app, RouteGroupBuilder admin)
    {
        var managers = admin.MapGroup("/invitations");
        var workers = app.MapGroup("/municipalities/{municipalityId:guid}/invitations").RequireAuthorization();
        managers.MapGet("", (Guid? municipalityId, int? offset, HttpContext http, IdentityDbContext db, CancellationToken ct) =>
            List("municipal", municipalityId, offset, http, db, ct));
        workers.MapGet("", (Guid municipalityId, int? offset, HttpContext http, IdentityDbContext db, CancellationToken ct) =>
            List("worker", municipalityId, offset, http, db, ct));
        managers.MapPost("", (InviteInput input, HttpContext http, InvitationWorkflow workflow, CancellationToken ct) =>
            workflow.Send("municipal", input.MunicipalityId, input.Email, null, http, ct)).RequireRateLimiting("credentials");
        workers.MapPost("", (Guid municipalityId, InviteInput input, HttpContext http, InvitationWorkflow workflow, CancellationToken ct) =>
            workflow.Send("worker", municipalityId, input.Email, null, http, ct)).RequireRateLimiting("credentials");
        managers.MapPost("/{id:guid}/resend", (Guid id, HttpContext http, InvitationWorkflow workflow, CancellationToken ct) =>
            workflow.Send("municipal", null, null, id, http, ct)).RequireRateLimiting("credentials");
        workers.MapPost("/{id:guid}/resend", (Guid municipalityId, Guid id, HttpContext http, InvitationWorkflow workflow, CancellationToken ct) =>
            workflow.Send("worker", municipalityId, null, id, http, ct)).RequireRateLimiting("credentials");
        managers.MapDelete("/{id:guid}", (Guid id, HttpContext http, InvitationWorkflow workflow, CancellationToken ct) =>
            workflow.Revoke("municipal", null, id, http, ct)).RequireRateLimiting("credentials");
        workers.MapDelete("/{id:guid}", (Guid municipalityId, Guid id, HttpContext http, InvitationWorkflow workflow, CancellationToken ct) =>
            workflow.Revoke("worker", municipalityId, id, http, ct)).RequireRateLimiting("credentials");
        app.MapPost("/invitations/accept", (AcceptInput input, HttpContext http, InvitationWorkflow workflow, CancellationToken ct) =>
            workflow.Accept(input, http, ct)).RequireAuthorization().RequireRateLimiting("verification");
    }

    private static async Task<IResult> List(string role, Guid? municipality, int? offset, HttpContext http, IdentityDbContext db, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "no-store";
        if (!ValidOffset(offset)) return Error(400, "Página inválida.");
        if (role == "worker" && !await CanInvite(db, Actor(http), role, municipality!.Value, ct)) return Results.StatusCode(403);
        var rows = await db.PersonnelInvitations.AsNoTracking()
            .Where(x => x.Role == role && (municipality == null || x.MunicipalityId == municipality))
            .OrderByDescending(x => x.SentAt).ThenBy(x => x.Id).Skip(offset ?? 0).Take(51).ToArrayAsync(ct);
        return Results.Ok(rows.Select(View));
    }

    internal static object View(PersonnelInvitation row) => new
    {
        row.Id, row.MunicipalityId, row.Email, row.Role, row.Delivery, row.ExpiresAt,
        status = row.AcceptedAt.HasValue ? "accepted" : row.RevokedAt.HasValue ? "revoked" :
            row.ExpiresAt <= DateTimeOffset.UtcNow ? "expired" : "pending"
    };

    internal sealed record InviteInput(Guid? MunicipalityId, string? Email);
    internal sealed record AcceptInput(Guid Id, string? Token);
}

internal sealed class InvitationWorkflow(IdentityDbContext db, MunicipalCatalog catalog, InvitationMailer mailer)
{
    public async Task<IResult> Send(string role, Guid? municipality, string? email, Guid? id, HttpContext http, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "no-store";
        var actor = Actor(http);
        if (role == "worker" && !await CanInvite(db, actor, role, municipality!.Value, ct)) return Results.StatusCode(403);
        if (id is { } invitationId)
        {
            var existing = await Scoped(role, municipality).AsNoTracking().SingleOrDefaultAsync(x => x.Id == invitationId, ct);
            if (existing is null) return Results.NotFound();
            municipality = existing.MunicipalityId;
            email = existing.Email;
        }
        email = email?.Trim();
        if (municipality is not Guid scope || scope == Guid.Empty || email is not { Length: > 0 and <= 254 } ||
            !MailAddress.TryCreate(email, out var address) || address.Address != email)
            return Error(400, "Indica un municipio y un correo válidos.");
        if (!mailer.IsConfigured) return Error(503, "Configura el origen público de UrbanGo para emitir invitaciones.");
        if (!await catalog.IsActive(scope, ct)) return Error(409, "El municipio debe estar activo.");

        var normalized = email.ToUpperInvariant();
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        var hash = Hash(token);
        PersonnelInvitation row;
        await using (var tx = await db.Database.BeginTransactionAsync(ct))
        {
            await LockAssignments(db, ct);
            if (!await CanInvite(db, actor, role, scope, ct)) return Results.StatusCode(403);
            var candidates = Scoped(role, scope).Where(x => x.AcceptedAt == null && x.RevokedAt == null);
            var open = id.HasValue ? await candidates.SingleOrDefaultAsync(x => x.Id == id.Value, ct)
                : await candidates.SingleOrDefaultAsync(x => x.NormalizedEmail == normalized, ct);
            if (id.HasValue && open is null) return Error(409, "La invitación ya no puede reenviarse.");
            if (open is not null && !id.HasValue) return Error(409, "Ya existe una invitación. Usa Reenviar.");
            var now = DateTimeOffset.UtcNow;
            if (open is not null && open.SentAt > now.AddMinutes(-1))
                return Error(429, "Espera un minuto antes de reenviar.");
            if (await db.PersonnelInvitations.CountAsync(x => x.IssuerId == actor && x.SentAt > now.AddHours(-1), ct) >= 30)
                return Error(429, "Se alcanzó el límite de invitaciones. Inténtalo más tarde.");
            row = open ?? new PersonnelInvitation { Role = role, MunicipalityId = scope, Email = email, NormalizedEmail = normalized };
            row.IssuerId = actor;
            row.TokenHash = hash;
            row.SentAt = now;
            row.ExpiresAt = now.AddHours(48);
            row.Delivery = "pending";
            if (open is null) db.Add(row);
            db.Add(Audit(http, id.HasValue ? role + ".invitation-resend" : role + ".invitation", row.Id, scope));
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        var delivered = await mailer.Deliver(row.Id, row.Email, token, ct);
        db.Entry(row).State = EntityState.Detached;
        row.Delivery = delivered ? "smtp-accepted" : "failed";
        await db.PersonnelInvitations.Where(x => x.Id == row.Id && x.TokenHash == hash)
            .ExecuteUpdateAsync(x => x.SetProperty(i => i.Delivery, row.Delivery), ct);
        db.Add(Audit(http, role + ".invitation-delivery", row.Id, scope, row.Delivery));
        await db.SaveChangesAsync(ct);
        return Results.Ok(PersonnelInvitationEndpoints.View(row));
    }

    public async Task<IResult> Revoke(string role, Guid? scope, Guid id, HttpContext http, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "no-store";
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAssignments(db, ct);
        if (role == "worker" && !await CanInvite(db, Actor(http), role, scope!.Value, ct)) return Results.StatusCode(403);
        var row = await Scoped(role, scope).SingleOrDefaultAsync(x => x.Id == id, ct);
        if (row is null) return Results.NotFound();
        if (row.AcceptedAt.HasValue || row.RevokedAt.HasValue) return Error(409, "La invitación ya fue cerrada.");
        row.RevokedAt = DateTimeOffset.UtcNow;
        db.Add(Audit(http, role + ".invitation-revoke", row.Id, row.MunicipalityId));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.NoContent();
    }

    public async Task<IResult> Accept(PersonnelInvitationEndpoints.AcceptInput input, HttpContext http, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "no-store";
        var actor = Actor(http);
        const string rejected = "La invitación no es válida para esta cuenta. Verifica tu correo o solicita un enlace nuevo.";
        if (input.Token is not { Length: 64 } token || token.Any(c => !char.IsAsciiHexDigit(c)))
            return Error(409, rejected);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAssignments(db, ct);
        var row = await db.PersonnelInvitations.SingleOrDefaultAsync(x => x.Id == input.Id, ct);
        if (row is null || row.RevokedAt.HasValue || row.AcceptedAt.HasValue || row.ExpiresAt <= DateTimeOffset.UtcNow ||
            !CryptographicOperations.FixedTimeEquals(Convert.FromHexString(row.TokenHash), Convert.FromHexString(Hash(token))) ||
            !await Verified(db).AnyAsync(x => x.Id == actor && x.NormalizedEmail == row.NormalizedEmail, ct) ||
            !await CanInvite(db, row.IssuerId, row.Role, row.MunicipalityId, ct) || !await catalog.IsActive(row.MunicipalityId, ct))
            return Error(409, rejected);
        var assignment = await db.MunicipalRoles.SingleOrDefaultAsync(x => x.UserId == actor && x.Role == row.Role &&
            x.MunicipalityId == row.MunicipalityId, ct);
        if (assignment?.IsSuspended == true) return Error(409, rejected);
        if (assignment is null) db.MunicipalRoles.Add(new(actor, row.MunicipalityId, row.Role, row.IssuerId));
        row.AcceptedAt = DateTimeOffset.UtcNow;
        db.Add(Audit(http, row.Role + ".invitation-accept", row.Id, row.MunicipalityId));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.NoContent();
    }

    private IQueryable<PersonnelInvitation> Scoped(string role, Guid? scope) =>
        db.PersonnelInvitations.Where(x => x.Role == role && (scope == null || x.MunicipalityId == scope));
    private static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}

internal sealed class InvitationMailer(HttpClient http, IConfiguration configuration, IWebHostEnvironment environment)
{
    private readonly Uri? origin = Origin(configuration["Administration:PublicOrigin"] ??
        (environment.IsDevelopment() ? "http://localhost:5173" : null));
    public bool IsConfigured => origin is not null;

    public async Task<bool> Deliver(Guid id, string email, string token, CancellationToken ct)
    {
        var mail = new PersonnelInvitationMail(Guid.NewGuid(), email,
            new Uri(origin!, $"/aceptar-invitacion#{id:D}.{token}").AbsoluteUri, DateTimeOffset.UtcNow);
        var protector = new MailRequestProtector(configuration["MailProtection:Key"]);
        using var payload = new ByteArrayContent(protector.Protect(mail, PersonnelInvitationMail.Purpose));
        payload.Headers.ContentType = new("application/octet-stream");
        try
        {
            using var response = await http.PostAsync("/internal/personnel-invitations", payload, ct);
            return (int)response.StatusCode == 204;
        }
        catch (HttpRequestException) { return false; }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return false; }
    }

    private static Uri? Origin(string? value) => Uri.TryCreate(value, UriKind.Absolute, out var result) &&
        (result.Scheme == "https" || result.Scheme == "http" && result.IsLoopback) && result.AbsolutePath == "/" &&
        result.UserInfo == "" && result.Query == "" && result.Fragment == "" ? result : null;
}
