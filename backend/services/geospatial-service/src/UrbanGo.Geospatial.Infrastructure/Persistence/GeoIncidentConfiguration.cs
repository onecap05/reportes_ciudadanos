using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using NetTopologySuite.Geometries;
using UrbanGo.Geospatial.Domain.Entities;
using UrbanGo.Geospatial.Domain.Incidents;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

internal sealed class GeoIncidentConfiguration : IEntityTypeConfiguration<GeoIncident>
{
    public void Configure(EntityTypeBuilder<GeoIncident> entity)
    {
        entity.ToTable("geo_incidents", "public", table =>
        {
            table.HasCheckConstraint("CK_geo_incidents_location",
                """NOT ST_IsEmpty("Location") AND ST_X("Location") BETWEEN -180 AND 180 AND ST_Y("Location") BETWEEN -90 AND 90""");
            table.HasCheckConstraint("CK_geo_incidents_category",
                """ "CategoryCode" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' """);
            table.HasCheckConstraint("CK_geo_incidents_status", ProjectionInboxEntry.StatusCheck);
            table.HasCheckConstraint("CK_geo_incidents_dates",
                """ "CreatedAt" <= "UpdatedAt" AND ("LastEventAt" IS NULL OR "LastEventAt" = "UpdatedAt") """);
        });
        entity.HasKey(item => item.IncidentId);
        entity.Property(item => item.IncidentId).ValueGeneratedNever();
        entity.Property(item => item.CategoryCode).HasMaxLength(GeoIncident.MaxCategoryLength).IsRequired();
        entity.Property(item => item.Status).HasConversion<string>().HasMaxLength(16);
        entity.Property(item => item.Location).IsRequired().HasColumnType("geometry(Point,4326)");
        entity.Property<Point>("LocationGeography").HasColumnType("geography(Point,4326)")
            .HasComputedColumnSql(""" "Location"::geography """, stored: true);
        entity.HasIndex(item => item.Location).HasMethod("gist");
        entity.HasIndex("LocationGeography").HasMethod("gist");
        entity.HasIndex(item => item.MunicipalityId);
        entity.HasIndex(item => new { item.MunicipalityId, item.CreatedAt }).IsCreatedConcurrently();
        entity.HasIndex(item => item.CategoryCode);
        entity.HasIndex(item => item.Status);
        entity.HasOne<Municipality>().WithMany().HasForeignKey(item => item.MunicipalityId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class ProjectionInboxEntry(Guid eventId, Guid incidentId, Guid municipalityId,
    DateTimeOffset occurredAt, GeoIncidentStatus? status, DateTimeOffset receivedAt)
{
    internal const string StatusCheck = """
        "Status" IN ('Pending', 'InReview', 'Assigned', 'InProgress', 'Resolved', 'Rejected', 'Cancelled')
        """;

    public Guid EventId { get; private set; } = eventId;
    public Guid IncidentId { get; private set; } = incidentId;
    public Guid MunicipalityId { get; private set; } = municipalityId;
    public DateTimeOffset OccurredAt { get; private set; } = occurredAt;
    public GeoIncidentStatus? Status { get; private set; } = status;
    public DateTimeOffset ReceivedAt { get; private set; } = receivedAt;
}

internal sealed class ProjectionInboxConfiguration : IEntityTypeConfiguration<ProjectionInboxEntry>
{
    public void Configure(EntityTypeBuilder<ProjectionInboxEntry> entity)
    {
        entity.ToTable("geo_incident_inbox", "public",
            table => table.HasCheckConstraint("CK_geo_incident_inbox_status", ProjectionInboxEntry.StatusCheck));
        entity.HasKey(item => item.EventId);
        entity.Property(item => item.EventId).ValueGeneratedNever();
        entity.Property(item => item.Status).HasConversion<string>().HasMaxLength(16);
        entity.HasIndex(item => new { item.IncidentId, item.MunicipalityId, item.OccurredAt })
            .IsDescending(false, false, true)
            .HasFilter(""" "Status" IS NOT NULL """);
    }
}
