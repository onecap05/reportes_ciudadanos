using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using UrbanGo.Geospatial.Application;
using UrbanGo.Geospatial.Application.Municipalities;
using UrbanGo.Geospatial.Infrastructure.Import;
using UrbanGo.Geospatial.Infrastructure.Persistence;

namespace UrbanGo.Geospatial.Infrastructure;

public static class InfrastructureModule
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, string connectionString)
    {
        var connection = new NpgsqlConnectionStringBuilder(connectionString)
        {
            IncludeErrorDetail = false,
            LogParameters = false
        };
        if (!string.Equals(connection.Database, "geospatial_db", StringComparison.Ordinal))
            throw new InvalidOperationException("Geospatial requiere una conexión a geospatial_db.");

        services.AddDbContext<GeospatialDbContext>(options =>
            options.UseNpgsql(connection.ConnectionString, postgres => postgres.UseNetTopologySuite()));
        services.AddScoped<IMunicipalityRepository, MunicipalityRepository>();
        services.AddScoped<IGeospatialReadiness, GeospatialReadiness>();
        services.AddSingleton(TimeProvider.System);
        services.AddScoped<InegiGeoJsonReader>();
        return services;
    }
}
