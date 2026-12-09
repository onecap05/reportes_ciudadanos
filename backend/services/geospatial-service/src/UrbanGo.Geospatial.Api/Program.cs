using Microsoft.AspNetCore.Diagnostics;
using UrbanGo.Geospatial.Api;
using UrbanGo.Geospatial.Application.Incidents;
using UrbanGo.Geospatial.Application.Locations;
using UrbanGo.Geospatial.Application.Municipalities;
using UrbanGo.Geospatial.Infrastructure;
using UrbanGo.Geospatial.Infrastructure.Messaging;

var command = args.FirstOrDefault();
var administrative = command is "migrate" or "import" or "set-active" or "publish-test-events";
var builder = WebApplication.CreateBuilder(administrative ? [] : args);
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GeospatialExceptionHandler>();
builder.Services.Configure<ExceptionHandlerOptions>(options => options.SuppressDiagnosticsCallback = _ => true);
builder.Services.AddScoped<MunicipalityQueries>();
builder.Services.AddScoped<MunicipalityAdministration>();
builder.Services.AddScoped<LocationValidation>();
builder.Services.AddScoped<SpatialIncidentQueries>();
builder.Services.AddScoped<IncidentProjection>();
builder.Services.AddScoped<ClusterAnalysis>();
if (!administrative)
    builder.AddDuplicateSearch();
builder.Services.AddHttpClient("identity-administration", client =>
{
    client.BaseAddress = new Uri(builder.Configuration["Identity:BaseUrl"] ?? "http://identity-service:8080");
    client.Timeout = TimeSpan.FromSeconds(5);
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false }).RemoveAllLoggers();

var connectionString = builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException("No se configuró la conexión de Geospatial.");
builder.Services.AddInfrastructure(connectionString);
var broker = builder.Configuration.GetSection("RabbitMq");
builder.Services.AddIncidentMessaging(new IncidentRabbitOptions(
    broker["Host"] ?? "localhost", broker["Username"] ?? "guest", broker["Password"] ?? "guest",
    broker["IncidentExchange"] ?? IncidentRabbitOptions.DefaultExchange,
    broker["GeospatialQueue"] ?? IncidentRabbitOptions.DefaultQueue),
    !administrative && broker["Host"] is not null && broker.GetValue("ConsumeGeospatial", true));

await using var app = builder.Build();
if (administrative)
{
    Environment.ExitCode = await AdministrativeCommands.RunAsync(app.Services, args);
    return;
}

app.UseExceptionHandler();
app.MapGet("/health", () => Results.Ok(new { service = "geospatial-service", status = "ok" }));
app.MapGet("/info", () => Results.Ok(new
{
    service = "geospatial-service",
    description = "Validación territorial y análisis espacial"
}));
app.MapGeospatialEndpoints();
app.MapSpatialIncidentEndpoints();
app.MapClusterEndpoints();
app.MapPost("/internal/duplicates/candidates", DuplicateEndpoint.SearchAsync);
app.MapPut("/internal/administration/municipalities/{id:guid}/active", MunicipalityActivation.Change);

await app.RunAsync();

public partial class Program { }
