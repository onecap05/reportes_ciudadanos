using Microsoft.EntityFrameworkCore;
using UrbanGo.Geospatial.Domain.Entities;
using UrbanGo.Geospatial.Domain.Incidents;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

public sealed class GeospatialDbContext(DbContextOptions<GeospatialDbContext> options) : DbContext(options)
{
    public DbSet<Municipality> Municipalities => Set<Municipality>();
    public DbSet<GeoIncident> GeoIncidents => Set<GeoIncident>();
    internal DbSet<ProjectionInboxEntry> IncidentInbox => Set<ProjectionInboxEntry>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasPostgresExtension("postgis");
        modelBuilder.ApplyConfiguration(new MunicipalityConfiguration());
        modelBuilder.ApplyConfiguration(new GeoIncidentConfiguration());
        modelBuilder.ApplyConfiguration(new ProjectionInboxConfiguration());
    }
}
