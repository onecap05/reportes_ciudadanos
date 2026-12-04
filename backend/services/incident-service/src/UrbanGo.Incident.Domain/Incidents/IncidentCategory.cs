namespace UrbanGo.Incident.Domain.Incidents;

public static class IncidentCategory
{
    public const string PowerOutage = "power-outage";
    public const string StreetLighting = "street-lighting";
    public const string Pothole = "pothole";
    public const string WaterLeak = "water-leak";
    public const string Waste = "waste";
    public const string Other = "other";

    public static IReadOnlyList<string> All { get; } =
        Array.AsReadOnly([PowerOutage, StreetLighting, Pothole, WaterLeak, Waste, Other]);

    public static bool Contains(string? code) => code is not null && All.Contains(code, StringComparer.Ordinal);
}
