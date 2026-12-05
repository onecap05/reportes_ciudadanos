using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class IncidentStatusHistoryConfiguration : IEntityTypeConfiguration<IncidentStatusHistory>
{
    public void Configure(EntityTypeBuilder<IncidentStatusHistory> entity)
    {
        entity.ToTable("incident_status_history", table =>
        {
            table.HasCheckConstraint("CK_incident_status_history_ids", """
                "Id" <> '00000000-0000-0000-0000-000000000000' AND
                ("ActorId" IS NULL OR "ActorId" <> '00000000-0000-0000-0000-000000000000')
                """);
            table.HasCheckConstraint("CK_incident_status_history_statuses",
                $"\"PreviousStatus\" IN ({IncidentConfiguration.StatusValues}) AND \"NewStatus\" IN ({IncidentConfiguration.StatusValues}) AND \"PreviousStatus\" <> \"NewStatus\"");
            table.HasCheckConstraint("CK_incident_status_history_occurred", """ isfinite("OccurredAt") """);
            table.HasCheckConstraint("CK_incident_status_history_revision", """ "IncidentRevision" IS NULL OR "IncidentRevision" > 0 """);
        });
        entity.HasKey(row => row.Id);
        entity.Property(row => row.Id).ValueGeneratedNever();
        entity.Property(row => row.PreviousStatus).HasConversion<string>();
        entity.Property(row => row.NewStatus).HasConversion<string>();
        entity.HasOne<IncidentAggregate>().WithMany().HasForeignKey(row => row.IncidentId).OnDelete(DeleteBehavior.Restrict);
        entity.HasIndex(row => new { row.IncidentId, row.OccurredAt });
        entity.HasIndex(row => new { row.ActorId, row.OccurredAt });
        entity.HasIndex(row => new { row.IncidentId, row.IncidentRevision }).IsUnique()
            .HasFilter(""" "IncidentRevision" IS NOT NULL """);
    }
}
