using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Api.Management;
using UrbanGo.Incident.Api.Reports;
using UrbanGo.Incident.Application.Categories;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure;
using UrbanGo.Incident.Infrastructure.Evidence;
using UrbanGo.Incident.Infrastructure.Persistence;
using UrbanGo.Incident.Infrastructure.Routing;

var migrate = args is ["migrate"];
var builder = WebApplication.CreateBuilder(migrate ? [] : args);
builder.Services.AddProblemDetails();
builder.Services.AddDataProtection();
builder.Services.AddSingleton<EvidencePlaybackGrant>();
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter<IncidentStatus>());
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter<WorkOrderStatus>());
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter<WorkOrderAction>());
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter<ItineraryState>());
});
builder.Services.AddIncidentPersistence(builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException("No se configuró la conexión de Incident."));
builder.Services.AddIncidentMessaging(builder.Configuration);
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<CitizenReports>();
builder.Services.AddScoped<DuplicateReports>();
builder.Services.AddSingleton<NominatimReverseGeocoder>();
builder.Services.AddSingleton<GeoapifyAutocomplete>();
builder.Services.AddHttpClient(GeoapifyAutocomplete.ClientName, http =>
{
    http.Timeout = TimeSpan.FromSeconds(4);
    http.MaxResponseContentBufferSize = 64 * 1024;
}).ConfigurePrimaryHttpMessageHandler(CreateServiceHandler).RemoveAllLoggers();
builder.Services.AddHttpClient(NominatimReverseGeocoder.ClientName, http =>
{
    http.Timeout = TimeSpan.FromSeconds(4);
    http.MaxResponseContentBufferSize = 64 * 1024;
    http.DefaultRequestHeaders.UserAgent.ParseAdd("UrbanGo/1.0");
    http.DefaultRequestHeaders.Accept.ParseAdd("application/json");
}).ConfigurePrimaryHttpMessageHandler(CreateServiceHandler).RemoveAllLoggers();
builder.Services.AddScoped<MunicipalWorkflow>();
var priorityPolicy = builder.Configuration.GetSection("Prioritization").Get<PriorityPolicy>() ?? new();
if (!priorityPolicy.IsValid()) throw new InvalidOperationException("La configuración de Prioritization está fuera del rango permitido.");
builder.Services.AddSingleton(priorityPolicy);
builder.Services.AddScoped<IncidentPriorities>();
var routing = builder.Configuration.GetSection("Routing").Get<RoutePlanningOptions>() ?? new();
if (!routing.IsValid()) throw new InvalidOperationException("La configuración de Routing está fuera del rango permitido.");
var routingBase = builder.Configuration["Routing:BaseUrl"];
Uri? routingUri = null;
if (!string.IsNullOrWhiteSpace(routingBase) &&
    (!Uri.TryCreate(routingBase, UriKind.Absolute, out routingUri) || routingUri.Scheme is not ("http" or "https") ||
     routingUri.AbsolutePath != "/" || routingUri.UserInfo.Length > 0 || routingUri.Query.Length > 0 || routingUri.Fragment.Length > 0))
    throw new InvalidOperationException("Routing:BaseUrl debe ser un origen HTTP(S) sin credenciales ni ruta.");
builder.Services.AddSingleton(routing);
builder.Services.AddScoped<WorkOrderRoutePlanner>();
builder.Services.AddSingleton<RoutePreviewGrant>();
builder.Services.AddHttpClient<IRoadRouter, OsrmRoadRouter>(http =>
{
    http.BaseAddress = routingUri;
    http.Timeout = Timeout.InfiniteTimeSpan;
    http.MaxResponseContentBufferSize = 4 * 1024 * 1024;
}).ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
{
    AllowAutoRedirect = false, UseCookies = false, UseProxy = false
}).RemoveAllLoggers();
var evidenceLimits = new EvidenceLimits(builder.Configuration.GetValue("Evidence:MaxBytes", 10 * 1024 * 1024),
    builder.Configuration.GetValue("Evidence:MaxPerReport", 3),
    builder.Configuration.GetValue("Evidence:MaxVideoBytes", 100 * 1024 * 1024),
    builder.Configuration.GetValue("Evidence:MaxVideosPerReport", 2));
if (evidenceLimits.MaxBytes is < 1 or > 20 * 1024 * 1024 || evidenceLimits.MaxPerReport is < 1 or > 20 ||
    evidenceLimits.MaxVideoBytes is < 1 or > 200 * 1024 * 1024 || evidenceLimits.MaxVideosPerReport is < 1 or > 10)
    throw new InvalidOperationException("Los límites de Evidence están fuera del intervalo admitido.");
builder.Services.AddSingleton(evidenceLimits);
builder.Services.AddSingleton<EvidenceImageReader>();
builder.Services.AddSingleton<EvidenceVideoReader>();
builder.Services.AddSingleton<MultipartEvidence>();
builder.Services.AddScoped<ReportEvidenceAccess>();
builder.Services.AddScoped<IReportEvidenceAccess>(services => services.GetRequiredService<ReportEvidenceAccess>());
builder.Services.AddScoped<IOperationalEvidence>(services => services.GetRequiredService<ReportEvidenceAccess>());
builder.Services.AddSingleton<IEvidenceObjectStore>(services => new S3EvidenceObjectStore(
    builder.Configuration["ObjectStorage:Endpoint"], builder.Configuration["ObjectStorage:AccessKey"],
    builder.Configuration["ObjectStorage:SecretKey"],
    builder.Configuration["ObjectStorage:EvidenceBucket"] ?? "urbango-incident-evidence",
    services.GetRequiredService<ILogger<S3EvidenceObjectStore>>()));
builder.Services.AddHostedService<EvidenceCleanupWorker>();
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
builder.Services.AddHttpClient<IDuplicateLookup, GeospatialDuplicateClient>(http =>
{
    http.BaseAddress = new Uri(builder.Configuration["Geospatial:BaseUrl"] ?? "http://geospatial-service:8080");
    http.Timeout = TimeSpan.FromSeconds(4);
}).ConfigurePrimaryHttpMessageHandler(CreateServiceHandler).RedactLoggedHeaders([GeospatialDuplicateClient.CredentialHeader]);
builder.Services.AddHttpClient<IPriorityConcentration, PriorityConcentrationClient>(http =>
{
    http.BaseAddress = new Uri(builder.Configuration["Geospatial:BaseUrl"] ?? "http://geospatial-service:8080");
    http.Timeout = TimeSpan.FromSeconds(4);
    http.MaxResponseContentBufferSize = 512 * 1024;
}).ConfigurePrimaryHttpMessageHandler(CreateServiceHandler).RedactLoggedHeaders([GeospatialDuplicateClient.CredentialHeader]);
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
app.MapPublicIncidents();
app.MapCitizenReports();
app.MapEvidencePlayback();
app.MapMunicipalWorkflow();

await app.RunAsync();

static SocketsHttpHandler CreateServiceHandler() => new() { AllowAutoRedirect = false, UseCookies = false };

public partial class Program { }
