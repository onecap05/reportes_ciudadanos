using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class MunicipalWorkflowAndWorkOrders : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "IncidentRevision",
                table: "incident_status_history",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddUniqueConstraint(
                name: "AK_incidents_Id_MunicipalityId",
                table: "incidents",
                columns: new[] { "Id", "MunicipalityId" });

            migrationBuilder.CreateTable(
                name: "work_orders",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    IncidentId = table.Column<Guid>(type: "uuid", nullable: false),
                    MunicipalityId = table.Column<Guid>(type: "uuid", nullable: false),
                    WorkerId = table.Column<Guid>(type: "uuid", nullable: false),
                    AssignedBy = table.Column<Guid>(type: "uuid", nullable: false),
                    AssignedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    StartedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    FinishedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Status = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    Progress = table.Column<int>(type: "integer", nullable: false),
                    Revision = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_work_orders", x => x.Id);
                    table.CheckConstraint("CK_work_orders_dates", "isfinite(\"AssignedAt\") AND isfinite(\"UpdatedAt\") AND \"UpdatedAt\" >= \"AssignedAt\"\nAND (\"StartedAt\" IS NULL OR (isfinite(\"StartedAt\") AND \"StartedAt\" BETWEEN \"AssignedAt\" AND \"UpdatedAt\"))\nAND (\"FinishedAt\" IS NULL OR (isfinite(\"FinishedAt\") AND \"StartedAt\" IS NOT NULL\n    AND \"FinishedAt\" BETWEEN \"StartedAt\" AND \"UpdatedAt\"))");
                    table.CheckConstraint("CK_work_orders_revision", " \"Revision\" > 0 ");
                    table.CheckConstraint("CK_work_orders_status", "(\"Status\" = 'Assigned' AND \"StartedAt\" IS NULL AND \"FinishedAt\" IS NULL AND \"Progress\" = 0)\nOR (\"Status\" = 'InProgress' AND \"StartedAt\" IS NOT NULL AND \"FinishedAt\" IS NULL AND \"Progress\" BETWEEN 0 AND 99)\nOR (\"Status\" = 'Completed' AND \"StartedAt\" IS NOT NULL AND \"FinishedAt\" IS NOT NULL AND \"Progress\" = 100)\nOR (\"Status\" = 'Cancelled' AND \"FinishedAt\" IS NULL AND \"Progress\" BETWEEN 0 AND 99)");
                    table.ForeignKey(
                        name: "FK_work_orders_incidents_IncidentId_MunicipalityId",
                        columns: x => new { x.IncidentId, x.MunicipalityId },
                        principalTable: "incidents",
                        principalColumns: new[] { "Id", "MunicipalityId" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "work_order_activity",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OrderId = table.Column<Guid>(type: "uuid", nullable: false),
                    Revision = table.Column<long>(type: "bigint", nullable: false),
                    Action = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    OccurredAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Progress = table.Column<int>(type: "integer", nullable: false),
                    Observation = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_work_order_activity", x => x.Id);
                    table.CheckConstraint("CK_work_order_activity_values", "\"Action\" IN ('Assigned','Started','Progress','Completed','Cancelled')\nAND \"Progress\" BETWEEN 0 AND 100 AND \"Revision\" > 0 AND isfinite(\"OccurredAt\")");
                    table.ForeignKey(
                        name: "FK_work_order_activity_work_orders_OrderId",
                        column: x => x.OrderId,
                        principalTable: "work_orders",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_incident_status_history_IncidentId_IncidentRevision",
                table: "incident_status_history",
                columns: new[] { "IncidentId", "IncidentRevision" },
                unique: true,
                filter: " \"IncidentRevision\" IS NOT NULL ");

            migrationBuilder.AddCheckConstraint(
                name: "CK_incident_status_history_revision",
                table: "incident_status_history",
                sql: " \"IncidentRevision\" IS NULL OR \"IncidentRevision\" > 0 ");

            migrationBuilder.CreateIndex(
                name: "IX_work_order_activity_OrderId_Revision",
                table: "work_order_activity",
                columns: new[] { "OrderId", "Revision" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_work_orders_IncidentId",
                table: "work_orders",
                column: "IncidentId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_work_orders_IncidentId_MunicipalityId",
                table: "work_orders",
                columns: new[] { "IncidentId", "MunicipalityId" });

            migrationBuilder.CreateIndex(
                name: "IX_work_orders_MunicipalityId_AssignedAt_Id",
                table: "work_orders",
                columns: new[] { "MunicipalityId", "AssignedAt", "Id" });

            migrationBuilder.CreateIndex(
                name: "IX_work_orders_MunicipalityId_WorkerId_Status_AssignedAt",
                table: "work_orders",
                columns: new[] { "MunicipalityId", "WorkerId", "Status", "AssignedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "work_order_activity");

            migrationBuilder.DropTable(
                name: "work_orders");

            migrationBuilder.DropUniqueConstraint(
                name: "AK_incidents_Id_MunicipalityId",
                table: "incidents");

            migrationBuilder.DropIndex(
                name: "IX_incident_status_history_IncidentId_IncidentRevision",
                table: "incident_status_history");

            migrationBuilder.DropCheckConstraint(
                name: "CK_incident_status_history_revision",
                table: "incident_status_history");

            migrationBuilder.DropColumn(
                name: "IncidentRevision",
                table: "incident_status_history");
        }
    }
}
