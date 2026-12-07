using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddVideoEvidenceKind : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_report_evidence_mime",
                table: "report_evidence");

            migrationBuilder.AddColumn<string>(
                name: "Kind",
                table: "report_evidence",
                type: "character varying(5)",
                maxLength: 5,
                nullable: false,
                defaultValue: "Image");

            migrationBuilder.CreateIndex(
                name: "IX_report_evidence_ReportId_Kind",
                table: "report_evidence",
                columns: new[] { "ReportId", "Kind" });

            migrationBuilder.AddCheckConstraint(
                name: "CK_report_evidence_mime",
                table: "report_evidence",
                sql: "(\"Kind\" = 'Image' AND \"MimeType\" IN ('image/jpeg','image/png','image/webp')) OR (\"Kind\" = 'Video' AND \"MimeType\" IN ('video/mp4','video/webm'))");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_report_evidence_ReportId_Kind",
                table: "report_evidence");

            migrationBuilder.DropCheckConstraint(
                name: "CK_report_evidence_mime",
                table: "report_evidence");

            migrationBuilder.DropColumn(
                name: "Kind",
                table: "report_evidence");

            migrationBuilder.AddCheckConstraint(
                name: "CK_report_evidence_mime",
                table: "report_evidence",
                sql: " \"MimeType\" IN ('image/jpeg','image/png','image/webp') ");
        }
    }
}
