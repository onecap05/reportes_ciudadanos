using System;
using Microsoft.EntityFrameworkCore.Migrations;
using NetTopologySuite.Geometries;

#nullable disable

namespace UrbanGo.Geospatial.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class IncidentSpatialProjection : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "geo_incident_inbox",
                schema: "public",
                columns: table => new
                {
                    EventId = table.Column<Guid>(type: "uuid", nullable: false),
                    IncidentId = table.Column<Guid>(type: "uuid", nullable: false),
                    MunicipalityId = table.Column<Guid>(type: "uuid", nullable: false),
                    OccurredAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    ReceivedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_geo_incident_inbox", x => x.EventId);
                    table.CheckConstraint("CK_geo_incident_inbox_status", "\"Status\" IN ('Pending', 'InReview', 'Assigned', 'InProgress', 'Resolved', 'Rejected', 'Cancelled')");
                });

            migrationBuilder.CreateTable(
                name: "geo_incidents",
                schema: "public",
                columns: table => new
                {
                    IncidentId = table.Column<Guid>(type: "uuid", nullable: false),
                    MunicipalityId = table.Column<Guid>(type: "uuid", nullable: false),
                    CategoryCode = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    Status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Location = table.Column<Point>(type: "geometry(Point,4326)", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    LastEventAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    HasStatusConflict = table.Column<bool>(type: "boolean", nullable: false),
                    LocationGeography = table.Column<Point>(type: "geography(Point,4326)", nullable: true, computedColumnSql: " \"Location\"::geography ", stored: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_geo_incidents", x => x.IncidentId);
                    table.CheckConstraint("CK_geo_incidents_category", " \"CategoryCode\" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' ");
                    table.CheckConstraint("CK_geo_incidents_dates", " \"CreatedAt\" <= \"UpdatedAt\" AND (\"LastEventAt\" IS NULL OR \"LastEventAt\" = \"UpdatedAt\") ");
                    table.CheckConstraint("CK_geo_incidents_location", "NOT ST_IsEmpty(\"Location\") AND ST_X(\"Location\") BETWEEN -180 AND 180 AND ST_Y(\"Location\") BETWEEN -90 AND 90");
                    table.CheckConstraint("CK_geo_incidents_status", "\"Status\" IN ('Pending', 'InReview', 'Assigned', 'InProgress', 'Resolved', 'Rejected', 'Cancelled')");
                    table.ForeignKey(
                        name: "FK_geo_incidents_municipalities_MunicipalityId",
                        column: x => x.MunicipalityId,
                        principalSchema: "public",
                        principalTable: "municipalities",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_geo_incident_inbox_IncidentId_MunicipalityId_OccurredAt",
                schema: "public",
                table: "geo_incident_inbox",
                columns: new[] { "IncidentId", "MunicipalityId", "OccurredAt" },
                descending: new[] { false, false, true },
                filter: " \"Status\" IS NOT NULL ");

            migrationBuilder.CreateIndex(
                name: "IX_geo_incidents_CategoryCode",
                schema: "public",
                table: "geo_incidents",
                column: "CategoryCode");

            migrationBuilder.CreateIndex(
                name: "IX_geo_incidents_Location",
                schema: "public",
                table: "geo_incidents",
                column: "Location")
                .Annotation("Npgsql:IndexMethod", "gist");

            migrationBuilder.CreateIndex(
                name: "IX_geo_incidents_LocationGeography",
                schema: "public",
                table: "geo_incidents",
                column: "LocationGeography")
                .Annotation("Npgsql:IndexMethod", "gist");

            migrationBuilder.CreateIndex(
                name: "IX_geo_incidents_MunicipalityId",
                schema: "public",
                table: "geo_incidents",
                column: "MunicipalityId");

            migrationBuilder.CreateIndex(
                name: "IX_geo_incidents_Status",
                schema: "public",
                table: "geo_incidents",
                column: "Status");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "geo_incident_inbox",
                schema: "public");

            migrationBuilder.DropTable(
                name: "geo_incidents",
                schema: "public");
        }
    }
}
