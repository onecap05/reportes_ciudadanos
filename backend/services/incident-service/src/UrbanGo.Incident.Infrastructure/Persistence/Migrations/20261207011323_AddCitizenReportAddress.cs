using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCitizenReportAddress : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Address_ExteriorNumber",
                table: "reports",
                type: "character varying(32)",
                maxLength: 32,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Address_Municipality",
                table: "reports",
                type: "character varying(160)",
                maxLength: 160,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Address_Neighborhood",
                table: "reports",
                type: "character varying(160)",
                maxLength: 160,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Address_PostalCode",
                table: "reports",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Address_Reference",
                table: "reports",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Address_State",
                table: "reports",
                type: "character varying(160)",
                maxLength: 160,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Address_Street",
                table: "reports",
                type: "character varying(160)",
                maxLength: 160,
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "Latitude",
                table: "reports",
                type: "double precision",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "Longitude",
                table: "reports",
                type: "double precision",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "CK_reports_coordinates",
                table: "reports",
                sql: "(\"Latitude\" IS NULL AND \"Longitude\" IS NULL) OR\r\n(\"Latitude\" IS NOT NULL AND \"Longitude\" IS NOT NULL AND\r\n \"Latitude\" BETWEEN -90 AND 90 AND \"Longitude\" BETWEEN -180 AND 180)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_reports_coordinates",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "Address_ExteriorNumber",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "Address_Municipality",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "Address_Neighborhood",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "Address_PostalCode",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "Address_Reference",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "Address_State",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "Address_Street",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "Latitude",
                table: "reports");

            migrationBuilder.DropColumn(
                name: "Longitude",
                table: "reports");
        }
    }
}
