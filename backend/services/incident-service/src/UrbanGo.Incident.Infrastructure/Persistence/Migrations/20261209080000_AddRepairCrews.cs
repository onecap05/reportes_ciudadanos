using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations;

public partial class AddRepairCrews : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(name: "repair_crews", columns: table => new
        {
            Id = table.Column<Guid>(type: "uuid", nullable: false),
            MunicipalityId = table.Column<Guid>(type: "uuid", nullable: false),
            Name = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
            NameKey = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
            LeaderId = table.Column<Guid>(type: "uuid", nullable: false),
            IsActive = table.Column<bool>(type: "boolean", nullable: false),
            CreatedBy = table.Column<Guid>(type: "uuid", nullable: false),
            CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            UpdatedBy = table.Column<Guid>(type: "uuid", nullable: false),
            UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            Revision = table.Column<long>(type: "bigint", nullable: false)
        }, constraints: table =>
        {
            table.PrimaryKey("PK_repair_crews", row => row.Id);
            table.CheckConstraint("CK_repair_crews_revision", "\"Revision\" > 0");
        });
        migrationBuilder.CreateTable(name: "repair_crew_members", columns: table => new
        {
            CrewId = table.Column<Guid>(type: "uuid", nullable: false),
            WorkerId = table.Column<Guid>(type: "uuid", nullable: false)
        }, constraints: table =>
        {
            table.PrimaryKey("PK_repair_crew_members", row => new { row.CrewId, row.WorkerId });
            table.ForeignKey("FK_repair_crew_members_repair_crews_CrewId", row => row.CrewId, "repair_crews", "Id", onDelete: ReferentialAction.Cascade);
        });
        migrationBuilder.CreateIndex("IX_repair_crews_MunicipalityId_NameKey", "repair_crews", new[] { "MunicipalityId", "NameKey" }, unique: true);
        migrationBuilder.CreateIndex("IX_repair_crew_members_WorkerId", "repair_crew_members", "WorkerId");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable("repair_crew_members");
        migrationBuilder.DropTable("repair_crews");
    }
}
