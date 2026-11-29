using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Identity.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddMunicipalRolesAndProfile : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "PreferredMunicipalityId",
                table: "users",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "Updates",
                table: "users",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.CreateTable(
                name: "municipal_role_assignments",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    MunicipalityId = table.Column<Guid>(type: "uuid", nullable: false),
                    Role = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    AssignedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    AssignedBy = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_municipal_role_assignments", x => new { x.UserId, x.MunicipalityId, x.Role });
                    table.CheckConstraint("CK_municipal_roles_role", "\"Role\" IN ('municipal', 'worker')");
                    table.ForeignKey(
                        name: "FK_municipal_role_assignments_users_UserId",
                        column: x => x.UserId,
                        principalTable: "users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_municipal_role_assignments_MunicipalityId_Role",
                table: "municipal_role_assignments",
                columns: new[] { "MunicipalityId", "Role" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "municipal_role_assignments");

            migrationBuilder.DropColumn(
                name: "PreferredMunicipalityId",
                table: "users");

            migrationBuilder.DropColumn(
                name: "Updates",
                table: "users");
        }
    }
}
