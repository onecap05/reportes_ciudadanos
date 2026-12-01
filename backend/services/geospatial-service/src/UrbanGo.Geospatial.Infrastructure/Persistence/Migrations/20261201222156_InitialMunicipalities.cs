using System;
using Microsoft.EntityFrameworkCore.Migrations;
using NetTopologySuite.Geometries;

#nullable disable

namespace UrbanGo.Geospatial.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialMunicipalities : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "public");

            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:PostgresExtension:postgis", ",,");

            migrationBuilder.CreateTable(
                name: "municipalities",
                schema: "public",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    StateCode = table.Column<string>(type: "character varying(2)", maxLength: 2, nullable: false),
                    MunicipalityCode = table.Column<string>(type: "character varying(3)", maxLength: 3, nullable: false),
                    Boundary = table.Column<MultiPolygon>(type: "geometry(MultiPolygon,4326)", nullable: false),
                    IsActive = table.Column<bool>(type: "boolean", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_municipalities", x => x.Id);
                    table.UniqueConstraint("UQ_municipalities_inegi", x => new { x.StateCode, x.MunicipalityCode });
                    table.CheckConstraint("CK_municipalities_boundary", "NOT ST_IsEmpty(\"Boundary\") AND ST_IsValid(\"Boundary\") AND ST_Area(\"Boundary\") > 0");
                    table.CheckConstraint("CK_municipalities_codes", "\"StateCode\" ~ '^[0-9]{2}$' AND \"MunicipalityCode\" ~ '^[0-9]{3}$'");
                    table.CheckConstraint("CK_municipalities_name", "btrim(\"Name\") <> ''");
                });

            migrationBuilder.CreateIndex(
                name: "IX_municipalities_boundary",
                schema: "public",
                table: "municipalities",
                column: "Boundary")
                .Annotation("Npgsql:IndexMethod", "gist");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "municipalities",
                schema: "public");
        }
    }
}
