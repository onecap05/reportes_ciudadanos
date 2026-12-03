using UrbanGo.Geospatial.Application.Incidents;
using UrbanGo.Geospatial.Domain.Incidents;

namespace UrbanGo.Geospatial.Api;

internal static class DuplicateConfiguration
{
    public static void AddDuplicateSearch(this WebApplicationBuilder builder)
    {
        var settings = builder.Configuration.GetSection("DuplicateDetection");
        var fallback = ReadPolicy(settings.GetSection("Default"));
        var categories = settings.GetSection("Categories").GetChildren()
            .ToDictionary(section => section.Key, ReadPolicy, StringComparer.Ordinal);
        builder.Services.AddSingleton(new DuplicatePolicies(fallback, categories));
        builder.Services.AddSingleton(new InternalServiceCredential(builder.Configuration["Geospatial:InternalToken"]));
        builder.Services.AddScoped<DuplicateSearch>();
    }

    private static DuplicatePolicy ReadPolicy(IConfigurationSection section) =>
        section.Get<DuplicatePolicy>() is { IsValid: true } policy
            ? policy
            : throw new InvalidOperationException($"Regla de duplicados inválida en {section.Path}.");
}
