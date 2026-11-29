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

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<MunicipalRoleAssignment>(entity =>
        {
            entity.ToTable("municipal_role_assignments", t => t.HasCheckConstraint(
                "CK_municipal_roles_role", "\"Role\" IN ('municipal', 'worker')"));
            entity.HasKey(r => new { r.UserId, r.MunicipalityId, r.Role });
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