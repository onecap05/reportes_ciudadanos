using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialIncidentCore : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "incidents",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    MunicipalityId = table.Column<Guid>(type: "uuid", nullable: false),
                    CategoryCode = table.Column<string>(type: "text", nullable: false),
                    Latitude = table.Column<double>(type: "double precision", nullable: false),
                    Longitude = table.Column<double>(type: "double precision", nullable: false),
                    Status = table.Column<string>(type: "text", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Revision = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_incidents", x => x.Id);
                    table.CheckConstraint("CK_incidents_category", "\"CategoryCode\" IN ('power-outage', 'street-lighting', 'pothole', 'water-leak', 'waste', 'other')");
                    table.CheckConstraint("CK_incidents_coordinates", "\"Latitude\" BETWEEN -90 AND 90 AND \"Longitude\" BETWEEN -180 AND 180");
                    table.CheckConstraint("CK_incidents_dates", "isfinite(\"CreatedAt\") AND isfinite(\"UpdatedAt\") AND \"UpdatedAt\" >= \"CreatedAt\"");
                    table.CheckConstraint("CK_incidents_ids", "\"Id\" <> '00000000-0000-0000-0000-000000000000' AND \"MunicipalityId\" <> '00000000-0000-0000-0000-000000000000'");
                    table.CheckConstraint("CK_incidents_revision", " \"Revision\" > 0 ");
                    table.CheckConstraint("CK_incidents_status", "\"Status\" IN ('Pending', 'InReview', 'Assigned', 'InProgress', 'Resolved', 'Rejected', 'Cancelled')");
                });

            migrationBuilder.CreateTable(
                name: "incident_status_history",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    IncidentId = table.Column<Guid>(type: "uuid", nullable: false),
                    PreviousStatus = table.Column<string>(type: "text", nullable: false),
                    NewStatus = table.Column<string>(type: "text", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: true),
                    OccurredAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Observation = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_incident_status_history", x => x.Id);
                    table.CheckConstraint("CK_incident_status_history_ids", "\"Id\" <> '00000000-0000-0000-0000-000000000000' AND\n(\"ActorId\" IS NULL OR \"ActorId\" <> '00000000-0000-0000-0000-000000000000')");
                    table.CheckConstraint("CK_incident_status_history_occurred", " isfinite(\"OccurredAt\") ");
                    table.CheckConstraint("CK_incident_status_history_statuses", "\"PreviousStatus\" IN ('Pending', 'InReview', 'Assigned', 'InProgress', 'Resolved', 'Rejected', 'Cancelled') AND \"NewStatus\" IN ('Pending', 'InReview', 'Assigned', 'InProgress', 'Resolved', 'Rejected', 'Cancelled') AND \"PreviousStatus\" <> \"NewStatus\"");
                    table.ForeignKey(
                        name: "FK_incident_status_history_incidents_IncidentId",
                        column: x => x.IncidentId,
                        principalTable: "incidents",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "reports",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Folio = table.Column<string>(type: "text", nullable: false),
                    CitizenId = table.Column<Guid>(type: "uuid", nullable: false),
                    IncidentId = table.Column<Guid>(type: "uuid", nullable: false),
                    Title = table.Column<string>(type: "text", nullable: false),
                    Description = table.Column<string>(type: "text", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_reports", x => x.Id);
                    table.CheckConstraint("CK_reports_created", " isfinite(\"CreatedAt\") ");
                    table.CheckConstraint("CK_reports_ids", "\"Id\" <> '00000000-0000-0000-0000-000000000000' AND \"CitizenId\" <> '00000000-0000-0000-0000-000000000000'");
                    table.CheckConstraint("CK_reports_required_text", "\"Folio\" ~ '[^[:space:]]' AND \"Title\" ~ '[^[:space:]]' AND \"Description\" ~ '[^[:space:]]'");
                    table.ForeignKey(
                        name: "FK_reports_incidents_IncidentId",
                        column: x => x.IncidentId,
                        principalTable: "incidents",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_incident_status_history_ActorId_OccurredAt",
                table: "incident_status_history",
                columns: new[] { "ActorId", "OccurredAt" });

            migrationBuilder.CreateIndex(
                name: "IX_incident_status_history_IncidentId_OccurredAt",
                table: "incident_status_history",
                columns: new[] { "IncidentId", "OccurredAt" });

            migrationBuilder.CreateIndex(
                name: "IX_incidents_CategoryCode_CreatedAt",
                table: "incidents",
                columns: new[] { "CategoryCode", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_incidents_CreatedAt",
                table: "incidents",
                column: "CreatedAt");

            migrationBuilder.CreateIndex(
                name: "IX_incidents_MunicipalityId_Status_CreatedAt",
                table: "incidents",
                columns: new[] { "MunicipalityId", "Status", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_incidents_Status_CreatedAt",
                table: "incidents",
                columns: new[] { "Status", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_reports_CitizenId_CreatedAt",
                table: "reports",
                columns: new[] { "CitizenId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_reports_Folio",
                table: "reports",
                column: "Folio",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_reports_IncidentId_CreatedAt",
                table: "reports",
                columns: new[] { "IncidentId", "CreatedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "incident_status_history");

            migrationBuilder.DropTable(
                name: "reports");

            migrationBuilder.DropTable(
                name: "incidents");
        }
    }
}
