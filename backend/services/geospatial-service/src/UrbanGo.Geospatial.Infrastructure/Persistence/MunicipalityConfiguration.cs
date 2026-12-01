using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using UrbanGo.Geospatial.Domain.Entities;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

internal sealed class MunicipalityConfiguration : IEntityTypeConfiguration<Municipality>
{
    public void Configure(EntityTypeBuilder<Municipality> entity)
    {
        entity.ToTable("municipalities", "public", table =>
        {
            table.HasCheckConstraint("CK_municipalities_codes",
                "\"StateCode\" ~ '^[0-9]{2}$' AND \"MunicipalityCode\" ~ '^[0-9]{3}$'");
            table.HasCheckConstraint("CK_municipalities_name", "btrim(\"Name\") <> ''");
            table.HasCheckConstraint("CK_municipalities_boundary",
                "NOT ST_IsEmpty(\"Boundary\") AND ST_IsValid(\"Boundary\") AND ST_Area(\"Boundary\") > 0");
        });
        entity.HasKey(item => item.Id);
        entity.Property(item => item.Id).ValueGeneratedNever();
        entity.Property(item => item.Name).IsRequired().HasMaxLength(Municipality.MaxNameLength);
        entity.Property(item => item.StateCode).IsRequired().HasMaxLength(2);
        entity.Property(item => item.MunicipalityCode).IsRequired().HasMaxLength(3);
        entity.HasAlternateKey(item => new { item.StateCode, item.MunicipalityCode })
            .HasName("UQ_municipalities_inegi");
        entity.Property(item => item.Boundary).IsRequired().HasColumnType("geometry(MultiPolygon,4326)");
        entity.HasIndex(item => item.Boundary).HasMethod("gist").HasDatabaseName("IX_municipalities_boundary");
    }
}
