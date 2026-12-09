using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class WorkOrderConfiguration : IEntityTypeConfiguration<WorkOrder>
{
    internal const string UniqueIncidentOrder = "IX_work_orders_IncidentId";

    public void Configure(EntityTypeBuilder<WorkOrder> entity)
    {
        entity.ToTable("work_orders", table =>
        {
            table.HasCheckConstraint("CK_work_orders_dates", """
                isfinite("AssignedAt") AND isfinite("UpdatedAt") AND "UpdatedAt" >= "AssignedAt"
                AND ("StartedAt" IS NULL OR (isfinite("StartedAt") AND "StartedAt" BETWEEN "AssignedAt" AND "UpdatedAt"))
                AND ("FinishedAt" IS NULL OR (isfinite("FinishedAt") AND "StartedAt" IS NOT NULL
                    AND "FinishedAt" BETWEEN "StartedAt" AND "UpdatedAt"))
                """);
            table.HasCheckConstraint("CK_work_orders_status", """
                ("Status" = 'Assigned' AND "StartedAt" IS NULL AND "FinishedAt" IS NULL AND "Progress" = 0)
                OR ("Status" = 'InProgress' AND "StartedAt" IS NOT NULL AND "FinishedAt" IS NULL AND "Progress" BETWEEN 0 AND 99)
                OR ("Status" = 'Completed' AND "StartedAt" IS NOT NULL AND "FinishedAt" IS NOT NULL AND "Progress" = 100)
                OR ("Status" = 'Cancelled' AND "FinishedAt" IS NULL AND "Progress" BETWEEN 0 AND 99)
                """);
            table.HasCheckConstraint("CK_work_orders_revision", """ "Revision" > 0 """);
        });
        entity.HasKey(order => order.Id);
        entity.Property(order => order.Id).ValueGeneratedNever();
        entity.Property(order => order.Status).HasConversion<string>().HasMaxLength(12);
        entity.Property(order => order.Revision).IsConcurrencyToken();
        entity.HasOne<IncidentAggregate>().WithMany()
            .HasForeignKey(order => new { order.IncidentId, order.MunicipalityId })
            .HasPrincipalKey(incident => new { incident.Id, incident.MunicipalityId })
            .OnDelete(DeleteBehavior.Restrict);
        entity.HasOne<Crew>().WithMany().HasForeignKey(order => order.CrewId).OnDelete(DeleteBehavior.Restrict);
        entity.Property(order => order.ResolutionPhotoKey).HasMaxLength(180);
        entity.Property(order => order.ResolutionPhotoMime).HasMaxLength(32);
        entity.HasIndex(order => order.IncidentId).IsUnique().HasDatabaseName(UniqueIncidentOrder);
        entity.HasIndex(order => new { order.MunicipalityId, order.AssignedAt, order.Id });
        entity.HasIndex(order => new { order.MunicipalityId, order.WorkerId, order.Status, order.AssignedAt });
        entity.HasMany(order => order.Activity).WithOne().HasForeignKey(change => change.OrderId)
            .OnDelete(DeleteBehavior.Restrict);
        entity.Navigation(order => order.Activity).UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}

internal sealed class WorkOrderActivityConfiguration : IEntityTypeConfiguration<WorkOrderActivity>
{
    public void Configure(EntityTypeBuilder<WorkOrderActivity> entity)
    {
        entity.ToTable("work_order_activity", table =>
        {
            table.HasCheckConstraint("CK_work_order_activity_values", """
                "Action" IN ('Assigned','Started','Progress','Completed','Cancelled','Reassigned')
                AND "Progress" BETWEEN 0 AND 100 AND "Revision" > 0 AND isfinite("OccurredAt")
                """);
        });
        entity.HasKey(change => change.Id);
        entity.Property(change => change.Id).ValueGeneratedNever();
        entity.Property(change => change.Action).HasConversion<string>().HasMaxLength(12);
        entity.Property(change => change.Observation).HasMaxLength(WorkOrder.MaxObservationLength);
        entity.HasIndex(change => new { change.OrderId, change.Revision }).IsUnique();
    }
}
