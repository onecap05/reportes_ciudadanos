using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class ReportConfiguration : IEntityTypeConfiguration<Report>
{
    public void Configure(EntityTypeBuilder<Report> entity)
    {
        entity.ToTable("reports", table =>
        {
            table.HasCheckConstraint("CK_reports_ids", """
                "Id" <> '00000000-0000-0000-0000-000000000000' AND "CitizenId" <> '00000000-0000-0000-0000-000000000000'
                """);
            table.HasCheckConstraint("CK_reports_required_text", """
                "Folio" ~ '[^[:space:]]' AND "Title" ~ '[^[:space:]]' AND "Description" ~ '[^[:space:]]'
                """);
            table.HasCheckConstraint("CK_reports_created", """ isfinite("CreatedAt") """);
        });
        entity.HasKey(report => report.Id);
        entity.Property(report => report.Id).ValueGeneratedNever();
        entity.Property(report => report.Folio).IsRequired();
        entity.Property(report => report.Title).IsRequired();
        entity.Property(report => report.Description).IsRequired();
        entity.HasIndex(report => report.Folio).IsUnique();
        entity.HasIndex(report => new { report.CitizenId, report.SubmissionId }).IsUnique()
            .HasFilter(""" "SubmissionId" IS NOT NULL """);
        entity.Property(report => report.SubmissionFingerprint).HasMaxLength(64);
        entity.HasIndex(report => new { report.CitizenId, report.CreatedAt });
        entity.HasIndex(report => new { report.IncidentId, report.CreatedAt });
    }
}
