using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class CrewConfiguration : IEntityTypeConfiguration<Crew>, IEntityTypeConfiguration<CrewMember>
{
    public void Configure(EntityTypeBuilder<Crew> entity)
    {
        entity.ToTable("repair_crews", table => table.HasCheckConstraint("CK_repair_crews_revision", "\"Revision\" > 0"));
        entity.HasKey(row => row.Id);
        entity.Property(row => row.Id).ValueGeneratedNever();
        entity.Property(row => row.Name).IsRequired().HasMaxLength(Crew.MaxNameLength);
        entity.Property(row => row.NameKey).IsRequired().HasMaxLength(Crew.MaxNameLength);
        entity.Property(row => row.Revision).IsConcurrencyToken();
        entity.HasIndex(row => new { row.MunicipalityId, row.NameKey }).IsUnique();
        entity.HasMany(row => row.Members).WithOne().HasForeignKey(row => row.CrewId).OnDelete(DeleteBehavior.Cascade);
        entity.Navigation(row => row.Members).UsePropertyAccessMode(PropertyAccessMode.Field);
    }

    public void Configure(EntityTypeBuilder<CrewMember> entity)
    {
        entity.ToTable("repair_crew_members");
        entity.HasKey(row => new { row.CrewId, row.WorkerId });
        entity.HasIndex(row => row.WorkerId);
    }
}
