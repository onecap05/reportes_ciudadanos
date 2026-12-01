using Microsoft.EntityFrameworkCore;
using UrbanGo.Geospatial.Domain.Entities;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

public sealed class GeospatialDbContext(DbContextOptions<GeospatialDbContext> options) : DbContext(options)
{
    public DbSet<Municipality> Municipalities => Set<Municipality>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasPostgresExtension("postgis");
        modelBuilder.ApplyConfiguration(new MunicipalityConfiguration());
    }
}
