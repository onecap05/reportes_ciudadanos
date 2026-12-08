using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddRouteItineraries : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "route_itineraries",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedBy = table.Column<Guid>(type: "uuid", nullable: false),
                    MunicipalityId = table.Column<Guid>(type: "uuid", nullable: false),
                    WorkerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Snapshot = table.Column<string>(type: "jsonb", nullable: false),
                    Digest = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    PublishedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    State = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Revision = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_route_itineraries", x => x.Id);
                    table.CheckConstraint("CK_route_itineraries_revision", " \"Revision\" > 0 ");
                    table.CheckConstraint("CK_route_itineraries_state", "(\"State\" = 'Draft' AND \"PublishedAt\" IS NULL) OR\r\n(\"State\" = 'Published' AND \"PublishedAt\" IS NOT NULL) OR \"State\" = 'Cancelled'");
                });

            migrationBuilder.CreateIndex(
                name: "IX_route_itineraries_MunicipalityId_CreatedAt_Id",
                table: "route_itineraries",
                columns: new[] { "MunicipalityId", "CreatedAt", "Id" });

            migrationBuilder.CreateIndex(
                name: "IX_route_itineraries_MunicipalityId_WorkerId_State_CreatedAt",
                table: "route_itineraries",
                columns: new[] { "MunicipalityId", "WorkerId", "State", "CreatedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "route_itineraries");
        }
    }
}
