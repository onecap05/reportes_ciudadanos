using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Application.Categories;
using UrbanGo.Incident.Infrastructure;
using UrbanGo.Incident.Infrastructure.Persistence;

var migrate = args is ["migrate"];
var builder = WebApplication.CreateBuilder(migrate ? [] : args);
builder.Services.AddProblemDetails();
builder.Services.AddIncidentPersistence(builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException("No se configuró la conexión de Incident."));
await using var app = builder.Build();
if (migrate)
{
    await using var scope = app.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<IncidentDbContext>().Database.MigrateAsync();
    return;
}

app.UseExceptionHandler();

// Liveness: no comprueba dependencias externas. Readiness se implementará después.
app.MapGet("/health", () => Results.Ok(new { service = "incident-service", status = "ok" }));
app.MapGet("/info", () => Results.Ok(new { service = "incident-service", description = "Reportes, incidentes y reparaciones" }));

// Sugerencias orientativas: el ciudadano elige finalmente la categoría.
app.MapGet("/categories/suggestions", (string? text) =>
    Results.Ok(new { suggestions = CategorySuggester.Suggest(text) }));

await app.RunAsync();
public partial class Program { }
