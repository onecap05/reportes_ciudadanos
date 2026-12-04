using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ReportEvidenceAndSubmissions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "SubmissionFingerprint",
                table: "reports",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "SubmissionId",
                table: "reports",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "report_evidence",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ReportId = table.Column<Guid>(type: "uuid", nullable: false),
                    ObjectKey = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    OriginalName = table.Column<string>(type: "character varying(180)", maxLength: 180, nullable: false),
                    MimeType = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Size = table.Column<int>(type: "integer", nullable: false),
                    ContentHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    TouchedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Ready = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_report_evidence", x => x.Id);
                    table.CheckConstraint("CK_report_evidence_mime", " \"MimeType\" IN ('image/jpeg','image/png','image/webp') ");
                    table.CheckConstraint("CK_report_evidence_size", " \"Size\" > 0 ");
                    table.ForeignKey(
                        name: "FK_report_evidence_reports_ReportId",
                        column: x => x.ReportId,
                        principalTable: "reports",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_reports_CitizenId_SubmissionId",
                table: "reports",
                columns: new[] { "CitizenId", "SubmissionId" },
                unique: true,
                filter: " \"SubmissionId\" IS NOT NULL ");

            migrationBuilder.CreateIndex(
                name: "IX_report_evidence_ObjectKey",
                table: "report_evidence",
                column: "ObjectKey",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_report_evidence_ReportId_ContentHash",
                table: "report_evidence",
                columns: new[] { "ReportId", "ContentHash" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_report_evidence_TouchedAt",
                table: "report_evidence",
                column: "TouchedAt",
                filter: " NOT \"Ready\" ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "report_evidence");

            migrationBuilder.DropIndex(
                name: "IX_reports_CitizenId_SubmissionId",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "SubmissionFingerprint",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "SubmissionId",
                table: "reports");
        }
    }
}
