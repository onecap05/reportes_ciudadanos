var builder = WebApplication.CreateBuilder(args);
builder.Services.AddProblemDetails();
var app = builder.Build();
app.UseExceptionHandler();

// Liveness: no comprueba dependencias externas. Readiness se implementará después.
app.MapGet("/health", () => Results.Ok(new { service = "identity-service", status = "ok" }));
app.MapGet("/info", () => Results.Ok(new { service = "identity-service", description = "Gestión de usuarios, credenciales y roles" }));

app.Run();
public partial class Program { }
