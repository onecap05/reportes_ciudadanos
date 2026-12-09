using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PublicEvidenceConsent : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "PubliclyVisible",
                table: "report_evidence",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddCheckConstraint(
                name: "CK_report_evidence_public_images",
                table: "report_evidence",
                sql: "NOT \"PubliclyVisible\" OR (\"Kind\" = 'Image' AND \"MimeType\" IN ('image/jpeg','image/png','image/webp'))");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_report_evidence_public_images",
                table: "report_evidence");

            migrationBuilder.DropColumn(
                name: "PubliclyVisible",
                table: "report_evidence");
        }
    }
}
