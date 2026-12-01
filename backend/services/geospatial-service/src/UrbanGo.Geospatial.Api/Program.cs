using Microsoft.AspNetCore.Diagnostics;
using UrbanGo.Geospatial.Api;
using UrbanGo.Geospatial.Application.Locations;
using UrbanGo.Geospatial.Application.Municipalities;
using UrbanGo.Geospatial.Infrastructure;

var command = args.FirstOrDefault();
var administrative = command is "migrate" or "import" or "set-active";
var builder = WebApplication.CreateBuilder(administrative ? [] : args);
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GeospatialExceptionHandler>();
builder.Services.Configure<ExceptionHandlerOptions>(options => options.SuppressDiagnosticsCallback = _ => true);
builder.Services.AddScoped<MunicipalityQueries>();
builder.Services.AddScoped<MunicipalityAdministration>();
builder.Services.AddScoped<LocationValidation>();

var connectionString = builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException("No se configuró la conexión de Geospatial.");
builder.Services.AddInfrastructure(connectionString);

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

await app.RunAsync();

public partial class Program { }
