using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using UrbanGo.Identity.Application.Users;
using UrbanGo.Identity.Infrastructure.Persistence;
using UrbanGo.Identity.Infrastructure.Security;

namespace UrbanGo.Identity.Infrastructure;

public static class InfrastructureModule
{
    public static IServiceCollection AddInfrastructure(
        this IServiceCollection services,
        string connectionString, byte[] verificationKey)
    {
        services.AddDbContext<IdentityDbContext>(options =>
            options.UseNpgsql(connectionString));

        services.AddScoped<IUserRepository, UserRepository>();

        services.AddScoped<IPasswordHashService,
            PasswordHashService>();

        services.AddScoped<RegisterUser>();
        services.AddScoped<IEmailVerificationService>(sp =>
            new EmailVerificationService(sp.GetRequiredService<IdentityDbContext>(), verificationKey));

        services.AddScoped<ICredentialSessionService>(sp => new CredentialSessionService(
            sp.GetRequiredService<IdentityDbContext>(), sp.GetRequiredService<IPasswordHashService>(),
            System.Security.Cryptography.HMACSHA256.HashData(verificationKey,
                System.Text.Encoding.UTF8.GetBytes("UrbanGo/password-reset/v2"))));
        services.AddScoped<IProfileService, ProfileService>();
        return services;
    }
}
