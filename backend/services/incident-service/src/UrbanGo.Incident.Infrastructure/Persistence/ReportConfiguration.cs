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
            table.HasCheckConstraint("CK_reports_coordinates", """
                ("Latitude" IS NULL AND "Longitude" IS NULL) OR
                ("Latitude" IS NOT NULL AND "Longitude" IS NOT NULL AND
                 "Latitude" BETWEEN -90 AND 90 AND "Longitude" BETWEEN -180 AND 180)
                """);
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
        entity.OwnsOne(report => report.Address, address =>
        {
            address.Property(value => value.Street).HasMaxLength(ReportAddress.NameLength);
            address.Property(value => value.ExteriorNumber).HasMaxLength(ReportAddress.NumberLength);
            address.Property(value => value.Neighborhood).HasMaxLength(ReportAddress.NameLength);
            address.Property(value => value.PostalCode).HasMaxLength(ReportAddress.PostalCodeLength);
            address.Property(value => value.Municipality).HasMaxLength(ReportAddress.NameLength);
            address.Property(value => value.State).HasMaxLength(ReportAddress.NameLength);
            address.Property(value => value.Reference).HasMaxLength(ReportAddress.ReferenceLength);
        });
    }
}
