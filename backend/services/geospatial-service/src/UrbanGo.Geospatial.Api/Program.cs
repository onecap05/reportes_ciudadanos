var builder = WebApplication.CreateBuilder(args);
builder.Services.AddProblemDetails();
var app = builder.Build();
app.UseExceptionHandler();

// Liveness: no comprueba dependencias externas. Readiness se implementará después.
app.MapGet("/health", () => Results.Ok(new { service = "geospatial-service", status = "ok" }));
app.MapGet("/info", () => Results.Ok(new { service = "geospatial-service", description = "Validación territorial y análisis espacial" }));

app.Run();
public partial class Program { }
