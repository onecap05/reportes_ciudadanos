using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Api.Reports;
using UrbanGo.Incident.Application.Categories;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure;
using UrbanGo.Incident.Infrastructure.Persistence;

var migrate = args is ["migrate"];
var builder = WebApplication.CreateBuilder(migrate ? [] : args);
builder.Services.AddProblemDetails();
builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter<IncidentStatus>()));
builder.Services.AddIncidentPersistence(builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException("No se configuró la conexión de Incident."));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<CitizenReports>();
builder.Services.AddHttpClient<IdentitySessionClient>(http =>
{
    http.BaseAddress = new Uri(builder.Configuration["Identity:BaseUrl"] ?? "http://identity-service:8080");
    http.Timeout = TimeSpan.FromSeconds(5);
}).ConfigurePrimaryHttpMessageHandler(CreateServiceHandler).RedactLoggedHeaders(["Authorization"]);
builder.Services.AddHttpClient<ITerritoryValidator, GeospatialTerritoryClient>(http =>
{
    http.BaseAddress = new Uri(builder.Configuration["Geospatial:BaseUrl"] ?? "http://geospatial-service:8080");
    http.Timeout = TimeSpan.FromSeconds(3);
}).ConfigurePrimaryHttpMessageHandler(CreateServiceHandler);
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
app.MapCitizenReports();

await app.RunAsync();

static SocketsHttpHandler CreateServiceHandler() => new() { AllowAutoRedirect = false, UseCookies = false };

public partial class Program { }
