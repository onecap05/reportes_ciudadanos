using UrbanGo.Incident.Application.Categories;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddProblemDetails();
var app = builder.Build();
app.UseExceptionHandler();

// Liveness: no comprueba dependencias externas. Readiness se implementará después.
app.MapGet("/health", () => Results.Ok(new { service = "incident-service", status = "ok" }));
app.MapGet("/info", () => Results.Ok(new { service = "incident-service", description = "Reportes, incidentes y reparaciones" }));

// Sugerencias orientativas: el ciudadano elige finalmente la categoría.
app.MapGet("/categories/suggestions", (string? text) =>
    Results.Ok(new { suggestions = CategorySuggester.Suggest(text) }));

app.Run();
public partial class Program { }
