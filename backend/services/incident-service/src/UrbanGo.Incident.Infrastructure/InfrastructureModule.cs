using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using UrbanGo.Incident.Application.Incidents;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Application.Messaging;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Infrastructure.Persistence;
using UrbanGo.Incident.Infrastructure.Messaging;

namespace UrbanGo.Incident.Infrastructure;

public static class InfrastructureModule
{
    public static IServiceCollection AddIncidentPersistence(this IServiceCollection services, string connectionString)
    {
        if (new NpgsqlConnectionStringBuilder(connectionString).Database != "incident_db")
            throw new InvalidOperationException("Incident requiere una conexión explícita a incident_db.");

        services.AddDbContext<IncidentDbContext>(options => options.UseNpgsql(connectionString));
        services.AddScoped<IIncidentRepository, IncidentRepository>();
        services.AddScoped<IReportRepository, ReportRepository>();
        services.AddScoped<IReportSubmissionStore, ReportSubmissionStore>();
        services.AddScoped<IWorkflowStore, WorkflowStore>();
        services.AddScoped<PersonnelReportStore>();
        services.AddScoped<ICrewStore, CrewStore>();
        services.AddScoped<IIncidentPriorityStore, IncidentPriorityStore>();
        services.AddScoped<IRouteOrderReader, RouteOrderReader>();
        services.AddScoped<IRouteItineraries, RouteItineraryStore>();
        services.AddScoped<IIncidentOutbox, IncidentOutbox>();
        services.AddScoped<IncidentEvents>();
        return services;
    }

    public static IServiceCollection AddIncidentMessaging(this IServiceCollection services, IConfiguration configuration)
    {
        var rabbit = configuration.GetSection("RabbitMq");
        var port = rabbit["Port"] is { } configuredPort ? int.Parse(configuredPort, System.Globalization.CultureInfo.InvariantCulture) : 5672;
        services.AddSingleton(new IncidentRabbitOptions(rabbit["Host"] ?? "rabbitmq", port,
            rabbit["Username"] ?? "guest", rabbit["Password"] ?? "guest",
            rabbit["IncidentExchange"] ?? "urbango.incidents.v1", rabbit["GeospatialQueue"] ?? "urbango.geospatial.incidents.v1"));
        services.AddSingleton<IOutboxPublisher, RabbitOutboxPublisher>();
        services.AddScoped<OutboxDispatch>();
        services.AddScoped<CommunityPriorityInbox>();
        services.AddHostedService<OutboxWorker>();
        services.AddHostedService<CommunityPriorityWorker>();
        return services;
    }
}
