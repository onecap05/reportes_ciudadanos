namespace UrbanGo.Incident.Domain.Incidents;

internal static class IncidentData
{
    public static Guid RequiredId(Guid value, string parameterName) =>
        value != Guid.Empty ? value : throw new ArgumentException("Se requiere un UUID no vacío.", parameterName);

    public static string RequiredText(string value, string parameterName) =>
        !string.IsNullOrWhiteSpace(value) ? value : throw new ArgumentException("Se requiere un valor.", parameterName);

    public static DateTimeOffset RequiredUtc(DateTimeOffset value, string parameterName) =>
        value != default ? value.ToUniversalTime() : throw new ArgumentException("Se requiere una fecha.", parameterName);
}
