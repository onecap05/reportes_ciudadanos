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

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasSequence<long>(ReportRepository.FolioSequence);
        modelBuilder.ApplyConfiguration(new IncidentConfiguration());
        modelBuilder.ApplyConfiguration(new ReportConfiguration());
        modelBuilder.ApplyConfiguration(new ReportEvidenceConfiguration());
        modelBuilder.ApplyConfiguration(new IncidentStatusHistoryConfiguration());
        modelBuilder.ApplyConfiguration(new WorkOrderConfiguration());
        modelBuilder.ApplyConfiguration(new WorkOrderActivityConfiguration());
        var messaging = new MessagingConfiguration();
        modelBuilder.ApplyConfiguration<OutboxEvent>(messaging);
        modelBuilder.ApplyConfiguration<CommunityInboxEntry>(messaging);
        modelBuilder.ApplyConfiguration<IncidentCommunityPriority>(messaging);
    }
}
