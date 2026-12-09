using UrbanGo.Shared.Contracts.Security;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using UrbanGo.Identity.Application.Users;
using UrbanGo.Identity.Infrastructure;
using UrbanGo.Identity.Infrastructure.Security;
using UrbanGo.Identity.Infrastructure.Persistence;
using UrbanGo.Identity.Api;

var migrate = args is ["migrate"];
var builder = WebApplication.CreateBuilder(migrate ? [] : args);

builder.Services.AddProblemDetails();
builder.Services.AddHttpClient<MunicipalCatalog>(client =>
{
    client.BaseAddress = new Uri(builder.Configuration["Geospatial:BaseUrl"] ?? "http://geospatial-service:8080");
    client.Timeout = TimeSpan.FromSeconds(5);
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false }).RemoveAllLoggers();
builder.Services.AddHttpClient<InvitationMailer>(client =>
{
    client.BaseAddress = new Uri(builder.Configuration["Notification:BaseUrl"] ?? "http://notification-service:8080");
    client.Timeout = TimeSpan.FromSeconds(20);
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false }).RemoveAllLoggers();
builder.Services.AddScoped<InvitationWorkflow>();
var mailProtector = new MailRequestProtector(builder.Configuration["MailProtection:Key"]);

var connectionString =
    builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException(
        "No se configuró PostgreSQL.");

builder.Services.AddScoped<LoginUser>();
builder.Services.AddScoped<PasswordResetDispatcher>();
builder.Services.AddSingleton(new PasswordResetPublisher(
    builder.Configuration["RabbitMq:Host"] ?? "localhost",
    builder.Configuration["RabbitMq:Username"] ?? "guest",
    builder.Configuration["RabbitMq:Password"] ?? "guest", mailProtector));
builder.Services.AddScoped<VerificationMailDispatcher>();
builder.Services.AddSingleton(new VerificationEmailPublisher(
    builder.Configuration["RabbitMq:Host"] ?? "localhost",
    builder.Configuration["RabbitMq:Username"] ?? "guest",
    builder.Configuration["RabbitMq:Password"] ?? "guest", mailProtector));

const string issuer = "UrbanGo.Identity";
const string audience = "UrbanGo.Api";

var secret = builder.Configuration["Jwt:SigningKey"]
    ?? throw new InvalidOperationException(
        "No se configuró la clave JWT.");

var keyBytes = Convert.FromBase64String(secret);

if (keyBytes.Length < 32)
    throw new InvalidOperationException(
        "La clave JWT debe tener al menos 256 bits.");

var verificationKey = HMACSHA256.HashData(keyBytes, Encoding.UTF8.GetBytes("UrbanGo/email-verification/v2"));
builder.Services.AddInfrastructure(connectionString, verificationKey);
var signingKey = new SymmetricSecurityKey(keyBytes);
builder.Services.AddSingleton(new SessionTokenIssuer(issuer, audience, signingKey));

builder.Services.AddAuthentication(
    JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.MapInboundClaims = false;
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = async context =>
            {
                if (!Guid.TryParse(context.Principal?.FindFirst("sub")?.Value, out var userId) ||
                    !Guid.TryParse(context.Principal?.FindFirst("sid")?.Value, out var sessionId))
                {
                    context.Fail("Invalid session");
                    return;
                }
                var sessions = context.HttpContext.RequestServices.GetRequiredService<ICredentialSessionService>();
                if (!await sessions.IsActiveAsync(userId, sessionId, context.HttpContext.RequestAborted))
                    context.Fail("Inactive session");
            }
        };

        options.TokenValidationParameters =
            new TokenValidationParameters
            {
                ValidateIssuer = true,
                ValidIssuer = issuer,
                ValidateAudience = true,
                ValidAudience = audience,
                ValidateLifetime = true,
                ValidateIssuerSigningKey = true,
                IssuerSigningKey = signingKey,
                ValidAlgorithms =
                    [SecurityAlgorithms.HmacSha256],
                ClockSkew = TimeSpan.Zero
            };
    });

builder.Services.AddAuthorization();

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
    options.AddFixedWindowLimiter("credentials", limiter =>
    {
        limiter.PermitLimit = 20;
        limiter.Window = TimeSpan.FromMinutes(1);
        limiter.QueueLimit = 0;
    });

    options.AddFixedWindowLimiter("registration", limiter =>
    {
        limiter.PermitLimit = 20;
        limiter.Window = TimeSpan.FromMinutes(1);
        limiter.QueueLimit = 0;
    });

    options.AddFixedWindowLimiter("login", limiter =>
    {
        limiter.PermitLimit = 10;
        limiter.Window = TimeSpan.FromMinutes(1);
        limiter.QueueLimit = 0;
    });

    options.AddFixedWindowLimiter("verification", limiter =>
    {
        limiter.PermitLimit = 20;
        limiter.Window = TimeSpan.FromMinutes(1);
        limiter.QueueLimit = 0;
    });
});

var app = builder.Build();
if (migrate)
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<IdentityDbContext>();
    await db.Database.MigrateAsync();
    return;
}

app.UseExceptionHandler();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/health", () => Results.Ok(new
{
    service = "identity-service",
    status = "ok"
}));

app.MapGet("/info", () => Results.Ok(new
{
    service = "identity-service",
    description = "Gestión de usuarios, credenciales y roles"
}));

app.MapPost("/register", async (
    RegisterUserRequest request,
    RegisterUser registerUser,
    VerificationMailDispatcher mailDispatcher,
    CancellationToken ct) =>
{
    var errors = RegisterUser.Validate(request);

    if (errors.Count > 0)
        return Results.ValidationProblem(errors);

    var user = await registerUser.ExecuteAsync(request, ct);
    if (user is not null)
        await mailDispatcher.SendAsync(user, ct);

    return Results.Accepted(value: new
    {
        message = "Solicitud de registro recibida."
    });
})
.RequireRateLimiting("registration");

app.MapPost("/login", async (
    LoginUserRequest request,
    LoginUser loginUser,
    ICredentialSessionService sessions,
    SessionTokenIssuer issuerService,
    CancellationToken ct) =>
{
    var user = await loginUser.ExecuteAsync(request, ct);

    if (user is null)
        return Results.Json(new
        {
            message = "No fue posible iniciar sesión."
        }, statusCode: 401);

    var grant = await sessions.StartAsync(user, ct);
    if (grant is null) return Results.Unauthorized();
    return Results.Ok(issuerService.Issue(grant));
})
.RequireRateLimiting("login");

app.MapProfileEndpoints();
app.MapPersonnelInvitations(app.MapSystemAdministration());
app.MapBrowserSessions();

app.MapPost("/verify-email", async (
    VerifyEmailRequest request,
    IEmailVerificationService verification,
    CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrWhiteSpace(request.Code))
        return Results.BadRequest(new
        {
            message = "Escribe tu correo y el código de seis dígitos."
        });

    bool verified = await verification.VerifyAsync(
        request.Email, request.Code, ct);

    if (!verified)
        return Results.BadRequest(new
        {
            message = "Código incorrecto, caducado, utilizado o sin intentos disponibles. Solicita uno nuevo."
        });

    return Results.Ok(new
    {
        message = "Correo electrónico verificado correctamente."
    });
})
.RequireRateLimiting("verification");

app.MapPost("/resend-verification", async (
    ResendVerificationRequest request,
    IUserRepository users,
    VerificationMailDispatcher mailDispatcher,
    CancellationToken ct) =>
{
    var email = request.Email?.Trim();
    if (!string.IsNullOrWhiteSpace(email) && email.Length <= 254)
    {
        var user = await users.FindByEmailAsync(email.ToUpperInvariant(), ct);
        if (user is { IsActive: true, EmailVerified: false })
            await mailDispatcher.SendAsync(user, ct);
    }
    return Results.Accepted(value: new
    {
        message = "Si la cuenta requiere verificacion, se procesara la solicitud."
    });
})
.RequireRateLimiting("verification");

app.MapPost("/refresh", async (RefreshRequest request,
    ICredentialSessionService sessions, SessionTokenIssuer issuerService, CancellationToken ct) =>
{
    var grant = await sessions.RefreshAsync(request.RefreshToken, ct);
    return grant is null ? Results.Unauthorized() : Results.Ok(issuerService.Issue(grant));
}).RequireRateLimiting("credentials");

app.MapPost("/logout", async (ClaimsPrincipal principal,
    ICredentialSessionService sessions, CancellationToken ct) =>
{
    await sessions.LogoutAsync(Guid.Parse(principal.FindFirst("sub")!.Value),
        Guid.Parse(principal.FindFirst("sid")!.Value), ct);
    return Results.NoContent();
}).RequireAuthorization();

app.MapPost("/forgot-password", async (ForgotPasswordRequest request,
    PasswordResetDispatcher dispatcher, CancellationToken ct) =>
{
    await dispatcher.SendAsync(request.Email, ct);
    return Results.Accepted(value: new { message = "Si la cuenta es elegible, se enviara un correo." });
}).RequireRateLimiting("credentials");

app.MapPost("/reset-password", async (ResetPasswordRequest request,
    ICredentialSessionService sessions, CancellationToken ct) =>
{
    if (PasswordPolicy.Validate(request.NewPassword) is { } passwordError)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["newPassword"] = [passwordError] });

    if (!await sessions.ResetAsync(request.Email, request.Code, request.NewPassword, ct))
        return Results.BadRequest(new { message = "El código es inválido, expiró o agotó sus intentos, o la nueva contraseña coincide con la actual." });
    return Results.Ok(new { message = "Contrasena actualizada. Inicia sesion nuevamente." });
}).RequireRateLimiting("credentials");

app.MapPost("/change-password", async (ChangePasswordRequest request,
    ClaimsPrincipal principal, ICredentialSessionService sessions, CancellationToken ct) =>
{
    if (PasswordPolicy.Validate(request.NewPassword) is { } passwordError)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["newPassword"] = [passwordError] });

    if (!await sessions.ChangeAsync(Guid.Parse(principal.FindFirst("sub")!.Value),
        request.CurrentPassword, request.NewPassword, ct))
        return Results.BadRequest(new { message = "La contraseña actual es incorrecta o la nueva contraseña coincide con la actual." });
    return Results.Ok(new { message = "Contrasena actualizada. Inicia sesion nuevamente." });
}).RequireAuthorization().RequireRateLimiting("credentials");

app.Run();

public partial class Program { }
