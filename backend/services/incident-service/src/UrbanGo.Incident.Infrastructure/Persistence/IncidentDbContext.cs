using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Messaging;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Infrastructure.Persistence;

public sealed class IncidentDbContext(DbContextOptions<IncidentDbContext> options) : DbContext(options)
{
    public DbSet<IncidentAggregate> Incidents => Set<IncidentAggregate>();
    public DbSet<Report> Reports => Set<Report>();
    public DbSet<ReportEvidence> ReportEvidence => Set<ReportEvidence>();
    public DbSet<IncidentStatusHistory> StatusHistory => Set<IncidentStatusHistory>();
    public DbSet<WorkOrder> WorkOrders => Set<WorkOrder>();
    public DbSet<WorkOrderActivity> WorkOrderActivity => Set<WorkOrderActivity>();
    internal DbSet<OutboxEvent> Outbox => Set<OutboxEvent>();
    internal DbSet<RouteItinerary> RouteItineraries => Set<RouteItinerary>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasSequence<long>(ReportRepository.FolioSequence);
        modelBuilder.ApplyConfiguration(new IncidentConfiguration());
        modelBuilder.ApplyConfiguration(new ReportConfiguration());
        modelBuilder.ApplyConfiguration(new ReportEvidenceConfiguration());
        modelBuilder.ApplyConfiguration(new IncidentStatusHistoryConfiguration());
        modelBuilder.ApplyConfiguration(new WorkOrderConfiguration());
        modelBuilder.ApplyConfiguration(new WorkOrderActivityConfiguration());
        modelBuilder.Entity<RouteItinerary>(entity =>
        {
            entity.ToTable("route_itineraries", table =>
            {
                table.HasCheckConstraint("CK_route_itineraries_revision", """ "Revision" > 0 """);
                table.HasCheckConstraint("CK_route_itineraries_state", """
                    ("State" = 'Draft' AND "PublishedAt" IS NULL) OR
                    ("State" = 'Published' AND "PublishedAt" IS NOT NULL) OR "State" = 'Cancelled'
                    """);
            });
            entity.HasKey(row => row.Id);
            entity.Property(row => row.Id).ValueGeneratedNever();
            entity.Property(row => row.State).HasConversion<string>().HasMaxLength(16);
            entity.Property(row => row.Snapshot).HasColumnType("jsonb");
            entity.Property(row => row.Digest).HasMaxLength(64);
            entity.Property(row => row.Revision).IsConcurrencyToken();
            entity.HasIndex(row => new { row.MunicipalityId, row.CreatedAt, row.Id });
            entity.HasIndex(row => new { row.MunicipalityId, row.WorkerId, row.State, row.CreatedAt });
        });
        modelBuilder.Entity<CrewAudit>(entity =>
        {
            entity.ToTable("repair_crew_audit");
            entity.HasKey(row => row.Id);
            entity.Property(row => row.Id).ValueGeneratedNever();
            entity.Property(row => row.Snapshot).HasColumnType("jsonb").IsRequired();
            entity.HasIndex(row => new { row.CrewId, row.Revision }).IsUnique();
            entity.HasIndex(row => new { row.MunicipalityId, row.OccurredAt });
        });
        var crews = new CrewConfiguration();
        modelBuilder.ApplyConfiguration<Crew>(crews);
        modelBuilder.ApplyConfiguration<CrewMember>(crews);
        var messaging = new MessagingConfiguration();
        modelBuilder.ApplyConfiguration<OutboxEvent>(messaging);
        modelBuilder.ApplyConfiguration<CommunityInboxEntry>(messaging);
        modelBuilder.ApplyConfiguration<IncidentCommunityPriority>(messaging);
    }
}
