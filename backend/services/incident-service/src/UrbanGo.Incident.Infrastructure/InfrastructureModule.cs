using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using UrbanGo.Incident.Application.Incidents;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Infrastructure.Persistence;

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
        return services;
    }
}
