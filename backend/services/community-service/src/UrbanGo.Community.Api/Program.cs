var builder = WebApplication.CreateBuilder(args);
builder.Services.AddProblemDetails();
var app = builder.Build();
app.UseExceptionHandler();

// Liveness: no comprueba dependencias externas. Readiness se implementará después.
app.MapGet("/health", () => Results.Ok(new { service = "community-service", status = "ok" }));
app.MapGet("/info", () => Results.Ok(new { service = "community-service", description = "Confirmaciones y prioridad comunitaria" }));

app.Run();
public partial class Program { }
