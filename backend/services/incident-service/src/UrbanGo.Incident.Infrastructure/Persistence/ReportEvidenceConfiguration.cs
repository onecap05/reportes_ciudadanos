using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class ReportEvidenceConfiguration : IEntityTypeConfiguration<ReportEvidence>
{
    public void Configure(EntityTypeBuilder<ReportEvidence> entity)
    {
        entity.ToTable("report_evidence", table =>
        {
            table.HasCheckConstraint("CK_report_evidence_size", """ "Size" > 0 """);
            table.HasCheckConstraint("CK_report_evidence_mime",
                """("Kind" = 'Image' AND "MimeType" IN ('image/jpeg','image/png','image/webp'))""" +
                """ OR ("Kind" = 'Video' AND "MimeType" IN ('video/mp4','video/webm'))""");
            table.HasCheckConstraint("CK_report_evidence_public_media",
                """NOT "PubliclyVisible" OR ("Ready" AND (("Kind" = 'Image' AND "MimeType" IN ('image/jpeg','image/png','image/webp')) OR ("Kind" = 'Video' AND "MimeType" IN ('video/mp4','video/webm'))))""");
        });
        entity.HasKey(row => row.Id);
        entity.Property(row => row.Id).ValueGeneratedNever();
        entity.Property(row => row.ObjectKey).HasMaxLength(80);
        entity.Property(row => row.OriginalName).HasMaxLength(180);
        entity.Property(row => row.MimeType).HasMaxLength(16);
        entity.Property(row => row.Kind).HasConversion<string>().HasMaxLength(5).HasDefaultValue(EvidenceKind.Image);
        entity.Property(row => row.ContentHash).HasMaxLength(64);
        entity.Property(row => row.PubliclyVisible).HasDefaultValue(false);
        entity.HasIndex(row => row.ObjectKey).IsUnique();
        entity.HasIndex(row => new { row.ReportId, row.ContentHash }).IsUnique();
        entity.HasIndex(row => new { row.ReportId, row.Kind });
        entity.HasIndex(row => row.TouchedAt).HasFilter(""" NOT "Ready" """);
        entity.HasOne<Report>().WithMany().HasForeignKey(row => row.ReportId).OnDelete(DeleteBehavior.Restrict);
    }
}
