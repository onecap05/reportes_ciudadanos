using System;
using Microsoft.EntityFrameworkCore.Migrations;
#nullable disable
namespace UrbanGo.Incident.Infrastructure.Persistence.Migrations;
public partial class CrewOrdersAndResolutionPhotos : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.AddColumn<Guid>("CrewId", "work_orders", type: "uuid", nullable: true);
        m.AddColumn<Guid>("ResolutionPhotoId", "work_orders", type: "uuid", nullable: true);
        m.AddColumn<string>("ResolutionPhotoKey", "work_orders", type: "character varying(180)", maxLength: 180, nullable: true);
        m.AddColumn<string>("ResolutionPhotoMime", "work_orders", type: "character varying(32)", maxLength: 32, nullable: true);
        m.AddColumn<int>("ResolutionPhotoSize", "work_orders", type: "integer", nullable: true);
        m.AddColumn<Guid>("ResolutionPhotoActor", "work_orders", type: "uuid", nullable: true);
        m.AddColumn<DateTimeOffset>("ResolutionPhotoAt", "work_orders", type: "timestamp with time zone", nullable: true);
        m.AddColumn<long>("ResolutionPhotoRevision", "work_orders", type: "bigint", nullable: true);
        m.AddColumn<Guid>("ResponsibleId", "work_order_activity", type: "uuid", nullable: true);
        m.AddColumn<Guid>("CrewId", "work_order_activity", type: "uuid", nullable: true);
        m.CreateTable("repair_crew_audit", table => new {
            Id = table.Column<Guid>(type: "uuid", nullable: false), CrewId = table.Column<Guid>(type: "uuid", nullable: false),
            MunicipalityId = table.Column<Guid>(type: "uuid", nullable: false), ActorId = table.Column<Guid>(type: "uuid", nullable: false),
            Revision = table.Column<long>(type: "bigint", nullable: false), OccurredAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            Snapshot = table.Column<string>(type: "jsonb", nullable: false)
        }, constraints: table => table.PrimaryKey("PK_repair_crew_audit", row => row.Id));
        m.CreateIndex("IX_repair_crew_audit_CrewId_Revision", "repair_crew_audit", new[] { "CrewId", "Revision" }, unique: true);
        m.CreateIndex("IX_repair_crew_audit_MunicipalityId_OccurredAt", "repair_crew_audit", new[] { "MunicipalityId", "OccurredAt" });
        m.AddColumn<Guid>("CrewId", "route_itineraries", type: "uuid", nullable: true);
        m.CreateIndex("IX_work_orders_CrewId", "work_orders", "CrewId");
        m.AddForeignKey("FK_work_orders_repair_crews_CrewId", "work_orders", "CrewId", "repair_crews", principalColumn: "Id", onDelete: ReferentialAction.Restrict);
        m.DropCheckConstraint("CK_work_order_activity_values", "work_order_activity");
        m.AddCheckConstraint("CK_work_order_activity_values", "work_order_activity", "\"Action\" IN ('Assigned','Started','Progress','Completed','Cancelled','Reassigned') AND \"Progress\" BETWEEN 0 AND 100 AND \"Revision\" > 0 AND isfinite(\"OccurredAt\")");
    }
    protected override void Down(MigrationBuilder m) => throw new NotSupportedException("La reversión requiere restaurar un respaldo compatible y una decisión explícita.");
}
