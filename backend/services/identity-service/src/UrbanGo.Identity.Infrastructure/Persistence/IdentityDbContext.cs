using Microsoft.EntityFrameworkCore;
using UrbanGo.Identity.Domain.Entities;

namespace UrbanGo.Identity.Infrastructure.Persistence;

public class IdentityDbContext : DbContext
{
    public IdentityDbContext(
        DbContextOptions<IdentityDbContext> options)
        : base(options)
    {
    }

    public DbSet<User> Users => Set<User>();

    public DbSet<EmailVerificationToken> EmailVerificationTokens
        => Set<EmailVerificationToken>();

    public DbSet<PasswordResetToken> PasswordResetTokens => Set<PasswordResetToken>();
    public DbSet<RefreshSession> RefreshSessions => Set<RefreshSession>();

    public DbSet<MunicipalRoleAssignment> MunicipalRoles => Set<MunicipalRoleAssignment>();
    public DbSet<SystemAdministrator> SystemAdministrators => Set<SystemAdministrator>();
    public DbSet<AdministrativeAudit> AdministrativeAudits => Set<AdministrativeAudit>();
    public DbSet<MunicipalityIncorporation> MunicipalityIncorporations => Set<MunicipalityIncorporation>();
    public DbSet<PersonnelInvitation> PersonnelInvitations => Set<PersonnelInvitation>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<SystemAdministrator>(entity =>
        {
            entity.ToTable("system_administrators");
            entity.HasKey(row => row.UserId);
            entity.HasOne<User>().WithOne().HasForeignKey<SystemAdministrator>(row => row.UserId)
                .OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<AdministrativeAudit>(entity =>
        {
            entity.ToTable("administrative_audit");
            entity.HasKey(row => row.Id);
            entity.Property(row => row.Action).HasMaxLength(80);
            entity.Property(row => row.Result).HasMaxLength(40);
            entity.Property(row => row.CorrelationId).HasMaxLength(128);
            entity.HasIndex(row => new { row.OccurredAt, row.Id });
            entity.HasIndex(row => new { row.MunicipalityId, row.OccurredAt });
        });
        modelBuilder.Entity<MunicipalityIncorporation>(entity =>
        {
            entity.ToTable("municipality_incorporations");
            entity.HasKey(row => row.Code);
            entity.Property(row => row.Code).HasMaxLength(5);
        });
        modelBuilder.Entity<PersonnelInvitation>(entity =>
        {
            entity.ToTable("personnel_invitations", table => table.HasCheckConstraint("CK_personnel_invitation_role",
                "\"Role\" IN ('municipal', 'worker')"));
            entity.HasKey(row => row.Id);
            entity.Property(row => row.Role).HasMaxLength(12);
            entity.Property(row => row.Email).HasMaxLength(254);
            entity.Property(row => row.NormalizedEmail).HasMaxLength(254);
            entity.Property(row => row.TokenHash).HasMaxLength(64);
            entity.Property(row => row.Delivery).HasMaxLength(20);
            entity.HasIndex(row => new { row.Role, row.MunicipalityId, row.NormalizedEmail }).IsUnique()
                .HasFilter("\"AcceptedAt\" IS NULL AND \"RevokedAt\" IS NULL");
            entity.HasIndex(row => new { row.Role, row.MunicipalityId, row.SentAt });
        });

        modelBuilder.Entity<MunicipalRoleAssignment>(entity =>
        {
            entity.ToTable("municipal_role_assignments", t => t.HasCheckConstraint(
                "CK_municipal_roles_role", "\"Role\" IN ('municipal', 'worker')"));
            entity.HasKey(r => new { r.UserId, r.MunicipalityId, r.Role });
            entity.Property(r => r.IsSuspended).HasDefaultValue(false);
            entity.Property(r => r.Role).HasMaxLength(20).IsRequired();
            entity.HasIndex(r => new { r.MunicipalityId, r.Role });
            entity.HasOne<User>().WithMany().HasForeignKey(r => r.UserId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<PasswordResetToken>(entity =>
        {
            entity.ToTable("password_reset_tokens");
            entity.HasKey(t => t.Id);
            entity.Property(t => t.TokenHash).IsRequired().HasMaxLength(64);
            entity.HasIndex(t => t.TokenHash).IsUnique();
            entity.HasIndex(t => t.UserId);
            entity.HasOne<User>().WithMany().HasForeignKey(t => t.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<RefreshSession>(entity =>
        {
            entity.ToTable("refresh_sessions");
            entity.HasKey(t => t.Id);
            entity.Property(t => t.TokenHash).IsRequired().HasMaxLength(64);
            entity.HasIndex(t => t.TokenHash).IsUnique();
            entity.HasIndex(t => t.UserId);
            entity.HasIndex(t => t.SessionId);
            entity.HasOne<User>().WithMany().HasForeignKey(t => t.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<User>(entity =>
        {
            entity.ToTable("users");
            entity.Property(u => u.Updates).HasDefaultValue(true);

            entity.HasKey(u => u.Id);

            entity.Property(u => u.Name)
                .IsRequired().HasMaxLength(100);

            entity.Property(u => u.Surname)
                .IsRequired().HasMaxLength(150);

            entity.Property(u => u.Email)
                .IsRequired().HasMaxLength(254);

            entity.Property(u => u.NormalizedEmail)
                .IsRequired().HasMaxLength(254);

            entity.HasIndex(u => u.NormalizedEmail)
                .IsUnique();

            entity.Property(u => u.PasswordHash)
                .IsRequired();

            entity.Property(u => u.CreatedAt)
                .IsRequired();
        });

        modelBuilder.Entity<EmailVerificationToken>(entity =>
        {
            entity.ToTable("email_verification_tokens");

            entity.HasKey(t => t.Id);

            entity.Property(t => t.TokenHash)
                .IsRequired().HasMaxLength(64);

            entity.HasIndex(t => t.TokenHash)
                .IsUnique();

            entity.HasIndex(t => t.UserId);

            entity.HasOne<User>()
                .WithMany()
                .HasForeignKey(t => t.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}
