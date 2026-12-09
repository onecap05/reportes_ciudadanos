using UrbanGo.Shared.Contracts.Security;
using UrbanGo.Notification.Api;
using UrbanGo.Notification.Infrastructure.Email;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddProblemDetails();
builder.Services.AddSingleton(new MailRequestProtector(builder.Configuration["MailProtection:Key"]));
builder.Services.AddSingleton(new SmtpVerificationSender(
    builder.Configuration["Smtp:Host"] ?? "mailpit",
    builder.Configuration.GetValue<int>("Smtp:Port", 1025),
    builder.Configuration.GetValue<bool>("Smtp:EnableTls", false),
    builder.Configuration["Smtp:From"] ?? "no-reply@urbango.test",
    builder.Configuration["Smtp:Username"],
    builder.Configuration["Smtp:Password"]));
builder.Services.AddHostedService<VerificationEmailWorker>();
builder.Services.AddSingleton<PersonnelInvitationDelivery>();
builder.Services.AddSingleton(new SmtpPasswordResetSender(
    builder.Configuration["Smtp:Host"] ?? "mailpit",
    builder.Configuration.GetValue<int>("Smtp:Port", 1025),
    builder.Configuration.GetValue<bool>("Smtp:EnableTls", false),
    builder.Configuration["Smtp:From"] ?? "no-reply@urbango.test",
    builder.Configuration["Smtp:Username"],
    builder.Configuration["Smtp:Password"]));
builder.Services.AddHostedService<PasswordResetWorker>();
builder.AddInbox();
var app = builder.Build();
app.Logger.LogInformation("SMTP configured: host={Host}, port={Port}, TLS={Tls}, usernameConfigured={UsernameConfigured}, passwordConfigured={PasswordConfigured}",
    builder.Configuration["Smtp:Host"] ?? "mailpit",
    builder.Configuration.GetValue<int>("Smtp:Port", 1025),
    builder.Configuration.GetValue<bool>("Smtp:EnableTls", false),
    !string.IsNullOrWhiteSpace(builder.Configuration["Smtp:Username"]),
    !string.IsNullOrWhiteSpace(builder.Configuration["Smtp:Password"]));
app.UseExceptionHandler();

// Liveness: no comprueba dependencias externas. Readiness se implementará después.
app.MapGet("/health", () => Results.Ok(new { service = "notification-service", status = "ok" }));
app.MapGet("/info", () => Results.Ok(new { service = "notification-service", description = "Notificaciones de la plataforma" }));

app.MapInbox();
app.MapPost("/internal/personnel-invitations", (HttpContext http, PersonnelInvitationDelivery delivery,
    MailRequestProtector protector, SmtpVerificationSender sender, ILogger<PersonnelInvitationDelivery> logs, CancellationToken ct) =>
    delivery.Send(http, protector, sender, logs, ct));
app.Run();
public partial class Program { }
