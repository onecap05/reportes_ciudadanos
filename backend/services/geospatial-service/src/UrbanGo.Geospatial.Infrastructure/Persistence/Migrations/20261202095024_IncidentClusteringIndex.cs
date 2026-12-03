using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Geospatial.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class IncidentClusteringIndex : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "IX_geo_incidents_MunicipalityId_CreatedAt",
                schema: "public",
                table: "geo_incidents",
                columns: new[] { "MunicipalityId", "CreatedAt" })
                .Annotation("Npgsql:CreatedConcurrently", true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_geo_incidents_MunicipalityId_CreatedAt",
                schema: "public",
                table: "geo_incidents");
        }
    }
}
