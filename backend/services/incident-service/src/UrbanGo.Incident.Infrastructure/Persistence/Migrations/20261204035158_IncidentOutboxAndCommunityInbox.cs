using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class IncidentOutboxAndCommunityInbox : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "community_priority_inbox",
                columns: table => new
                {
                    EventId = table.Column<Guid>(type: "uuid", nullable: false),
                    IncidentId = table.Column<Guid>(type: "uuid", nullable: false),
                    MunicipalityId = table.Column<Guid>(type: "uuid", nullable: false),
                    Revision = table.Column<long>(type: "bigint", nullable: false),
                    ReceivedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_community_priority_inbox", x => x.EventId);
                    table.CheckConstraint("CK_community_priority_inbox_revision", " \"Revision\" > 0 ");
                    table.ForeignKey(
                        name: "FK_community_priority_inbox_incidents_IncidentId_MunicipalityId",
                        columns: x => new { x.IncidentId, x.MunicipalityId },
                        principalTable: "incidents",
                        principalColumns: new[] { "Id", "MunicipalityId" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "incident_community_priority",
                columns: table => new
                {
                    IncidentId = table.Column<Guid>(type: "uuid", nullable: false),
                    MunicipalityId = table.Column<Guid>(type: "uuid", nullable: false),
                    Revision = table.Column<long>(type: "bigint", nullable: false),
                    Score = table.Column<int>(type: "integer", nullable: false),
                    Level = table.Column<string>(type: "character varying(6)", maxLength: 6, nullable: false),
                    OccurredAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_incident_community_priority", x => x.IncidentId);
                    table.CheckConstraint("CK_incident_community_priority_values", " \"Revision\" > 0 AND \"Score\" >= 0 AND \"Level\" IN ('low','medium','high') ");
                    table.ForeignKey(
                        name: "FK_incident_community_priority_incidents_IncidentId_Municipali~",
                        columns: x => new { x.IncidentId, x.MunicipalityId },
                        principalTable: "incidents",
                        principalColumns: new[] { "Id", "MunicipalityId" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "incident_outbox",
                columns: table => new
                {
                    EventId = table.Column<Guid>(type: "uuid", nullable: false),
                    IncidentId = table.Column<Guid>(type: "uuid", nullable: false),
                    Revision = table.Column<long>(type: "bigint", nullable: false),
                    Position = table.Column<int>(type: "integer", nullable: false),
                    Type = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    Payload = table.Column<string>(type: "jsonb", nullable: false),
                    OccurredAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    NextAttemptAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    PublishedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    Attempts = table.Column<int>(type: "integer", nullable: false),
                    LastError = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_incident_outbox", x => x.EventId);
                    table.CheckConstraint("CK_incident_outbox_position", " \"Revision\" > 0 AND \"Position\" >= 0 AND \"Attempts\" >= 0 ");
                    table.ForeignKey(
                        name: "FK_incident_outbox_incidents_IncidentId",
                        column: x => x.IncidentId,
                        principalTable: "incidents",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_community_priority_inbox_IncidentId_MunicipalityId",
                table: "community_priority_inbox",
                columns: new[] { "IncidentId", "MunicipalityId" });

            migrationBuilder.CreateIndex(
                name: "IX_incident_community_priority_IncidentId_MunicipalityId",
                table: "incident_community_priority",
                columns: new[] { "IncidentId", "MunicipalityId" });

            migrationBuilder.CreateIndex(
                name: "IX_incident_outbox_IncidentId_Revision_Position",
                table: "incident_outbox",
                columns: new[] { "IncidentId", "Revision", "Position" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_incident_outbox_NextAttemptAt_EventId",
                table: "incident_outbox",
                columns: new[] { "NextAttemptAt", "EventId" },
                filter: " \"PublishedAt\" IS NULL ");

            migrationBuilder.CreateIndex(
                name: "IX_incident_outbox_unpublished_sequence",
                table: "incident_outbox",
                columns: new[] { "IncidentId", "Revision", "Position" },
                filter: " \"PublishedAt\" IS NULL ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "community_priority_inbox");

            migrationBuilder.DropTable(
                name: "incident_community_priority");

            migrationBuilder.DropTable(
                name: "incident_outbox");
        }
    }
}
