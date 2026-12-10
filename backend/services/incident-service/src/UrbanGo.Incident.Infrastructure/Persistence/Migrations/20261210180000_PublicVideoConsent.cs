using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations;

public partial class PublicVideoConsent : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropCheckConstraint("CK_report_evidence_public_images", "report_evidence");
        migrationBuilder.AddCheckConstraint(
            "CK_report_evidence_public_media", "report_evidence",
            """NOT "PubliclyVisible" OR ("Ready" AND (("Kind" = 'Image' AND "MimeType" IN ('image/jpeg','image/png','image/webp')) OR ("Kind" = 'Video' AND "MimeType" IN ('video/mp4','video/webm'))))""");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Older versions can only publish photographs. Retain all video rows and objects.
        migrationBuilder.Sql("""UPDATE report_evidence SET "PubliclyVisible" = FALSE WHERE "Kind" = 'Video' AND "PubliclyVisible" """);
        migrationBuilder.DropCheckConstraint("CK_report_evidence_public_media", "report_evidence");
        migrationBuilder.AddCheckConstraint(
            "CK_report_evidence_public_images", "report_evidence",
            """NOT "PubliclyVisible" OR ("Kind" = 'Image' AND "MimeType" IN ('image/jpeg','image/png','image/webp'))""");
    }
}
