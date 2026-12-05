using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class IncidentConfiguration : IEntityTypeConfiguration<IncidentAggregate>
{
    public void Configure(EntityTypeBuilder<IncidentAggregate> entity)
    {
        entity.ToTable("incidents", table =>
        {
            table.HasCheckConstraint("CK_incidents_ids", """
                "Id" <> '00000000-0000-0000-0000-000000000000' AND "MunicipalityId" <> '00000000-0000-0000-0000-000000000000'
                """);
            table.HasCheckConstraint("CK_incidents_category", $"\"CategoryCode\" IN ({SqlLiterals(IncidentCategory.All)})");
            table.HasCheckConstraint("CK_incidents_status", $"\"Status\" IN ({StatusValues})");
            table.HasCheckConstraint("CK_incidents_coordinates", """
                "Latitude" BETWEEN -90 AND 90 AND "Longitude" BETWEEN -180 AND 180
                """);
            table.HasCheckConstraint("CK_incidents_revision", """ "Revision" > 0 """);
            table.HasCheckConstraint("CK_incidents_dates", """
                isfinite("CreatedAt") AND isfinite("UpdatedAt") AND "UpdatedAt" >= "CreatedAt"
                """);
        });

        entity.HasKey(incident => incident.Id);
        entity.Property(incident => incident.Id).ValueGeneratedNever();
        entity.Property(incident => incident.CategoryCode).IsRequired();
        entity.Property(incident => incident.Status).HasConversion<string>();
        entity.Property(incident => incident.Revision).IsConcurrencyToken();
        entity.HasIndex(incident => new { incident.MunicipalityId, incident.Status, incident.CreatedAt });
        entity.HasIndex(incident => new { incident.Status, incident.CreatedAt });
        entity.HasIndex(incident => new { incident.CategoryCode, incident.CreatedAt });
        entity.HasIndex(incident => incident.CreatedAt);

        entity.HasMany(incident => incident.Reports).WithOne().HasForeignKey(report => report.IncidentId)
            .OnDelete(DeleteBehavior.Restrict);
        entity.Navigation(incident => incident.Reports).UsePropertyAccessMode(PropertyAccessMode.Field);
    }

    internal static string StatusValues => SqlLiterals(Enum.GetNames<IncidentStatus>());

    private static string SqlLiterals(IEnumerable<string> values) =>
        string.Join(", ", values.Select(value => $"'{value.Replace("'", "''")}'"));
}
