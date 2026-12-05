using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Infrastructure.Messaging;

internal sealed class MessagingConfiguration :
    IEntityTypeConfiguration<OutboxEvent>, IEntityTypeConfiguration<CommunityInboxEntry>,
    IEntityTypeConfiguration<IncidentCommunityPriority>
{
    public void Configure(EntityTypeBuilder<OutboxEvent> entity)
    {
        entity.ToTable("incident_outbox", table => table.HasCheckConstraint("CK_incident_outbox_position",
            """ "Revision" > 0 AND "Position" >= 0 AND "Attempts" >= 0 """));
        entity.HasKey(row => row.EventId);
        entity.Property(row => row.EventId).ValueGeneratedNever();
        entity.Property(row => row.Type).HasMaxLength(64);
        entity.Property(row => row.Payload).HasColumnType("jsonb");
        entity.Property(row => row.LastError).HasMaxLength(80);
        entity.HasOne<IncidentAggregate>().WithMany().HasForeignKey(row => row.IncidentId).OnDelete(DeleteBehavior.Restrict);
        entity.HasIndex(row => new { row.IncidentId, row.Revision, row.Position }).IsUnique();
        entity.HasIndex(row => new { row.IncidentId, row.Revision, row.Position }, "IX_incident_outbox_unpublished_sequence")
            .HasFilter(""" "PublishedAt" IS NULL """);
        entity.HasIndex(row => new { row.NextAttemptAt, row.EventId }).HasFilter(""" "PublishedAt" IS NULL """);
    }

    public void Configure(EntityTypeBuilder<CommunityInboxEntry> entity)
    {
        entity.ToTable("community_priority_inbox", table => table.HasCheckConstraint("CK_community_priority_inbox_revision",
            """ "Revision" > 0 """));
        entity.HasKey(row => row.EventId);
        entity.Property(row => row.EventId).ValueGeneratedNever();
        entity.HasOne<IncidentAggregate>().WithMany().HasForeignKey(row => new { row.IncidentId, row.MunicipalityId })
            .HasPrincipalKey(row => new { row.Id, row.MunicipalityId }).OnDelete(DeleteBehavior.Restrict);
    }

    public void Configure(EntityTypeBuilder<IncidentCommunityPriority> entity)
    {
        entity.ToTable("incident_community_priority", table => table.HasCheckConstraint("CK_incident_community_priority_values",
            """ "Revision" > 0 AND "Score" >= 0 AND "Level" IN ('low','medium','high') """));
        entity.HasKey(row => row.IncidentId);
        entity.Property(row => row.IncidentId).ValueGeneratedNever();
        entity.Property(row => row.Level).HasMaxLength(6);
        entity.HasOne<IncidentAggregate>().WithMany().HasForeignKey(row => new { row.IncidentId, row.MunicipalityId })
            .HasPrincipalKey(row => new { row.Id, row.MunicipalityId }).OnDelete(DeleteBehavior.Restrict);
    }
}
