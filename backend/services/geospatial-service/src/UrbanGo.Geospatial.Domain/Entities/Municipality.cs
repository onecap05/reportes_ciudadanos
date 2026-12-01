using NetTopologySuite.Geometries;

namespace UrbanGo.Geospatial.Domain.Entities;

public sealed class Municipality
{
    public const int BoundarySrid = 4326;
    public const int MaxNameLength = 200;

    private Municipality() { }

    public Municipality(string name, string stateCode, string municipalityCode, MultiPolygon boundary,
        DateTimeOffset createdAt)
    {
        if (!IsCode(stateCode, 2) || !IsCode(municipalityCode, 3))
            throw new ArgumentException("Se requieren las claves INEGI de entidad (2 dígitos) y municipio (3 dígitos).");

        Id = Guid.NewGuid();
        StateCode = stateCode;
        MunicipalityCode = municipalityCode;
        Name = ValidateName(name);
        Boundary = ValidateBoundary(boundary);
        IsActive = true;
        CreatedAt = createdAt.ToUniversalTime();
    }

    public Guid Id { get; private set; }
    public string Name { get; private set; } = null!;
    public string StateCode { get; private set; } = null!;
    public string MunicipalityCode { get; private set; } = null!;
    public MultiPolygon Boundary { get; private set; } = null!;
    public bool IsActive { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset? UpdatedAt { get; private set; }

    public bool UpdateTerritory(Municipality source, DateTimeOffset now)
    {
        if (StateCode != source.StateCode || MunicipalityCode != source.MunicipalityCode)
            throw new ArgumentException("La actualización debe conservar las claves INEGI.", nameof(source));

        if (Name == source.Name && Boundary.EqualsExact(source.Boundary))
            return false;

        Name = ValidateName(source.Name);
        Boundary = ValidateBoundary(source.Boundary);
        UpdatedAt = now.ToUniversalTime();
        return true;
    }

    public void SetActive(bool active, DateTimeOffset now)
    {
        if (IsActive == active)
            return;

        IsActive = active;
        UpdatedAt = now.ToUniversalTime();
    }

    public static bool IsCode(string? code, int length) =>
        code is not null && code.Length == length && code.All(char.IsAsciiDigit);

    private static string ValidateName(string name)
    {
        if (string.IsNullOrWhiteSpace(name) || name.Trim().Length > MaxNameLength)
            throw new ArgumentException($"El nombre debe tener entre 1 y {MaxNameLength} caracteres.", nameof(name));

        return name.Trim();
    }

    private static MultiPolygon ValidateBoundary(MultiPolygon boundary)
    {
        ArgumentNullException.ThrowIfNull(boundary);
        if (boundary.SRID != BoundarySrid || boundary.IsEmpty ||
            boundary.Coordinates.Any(point => !double.IsFinite(point.X) || !double.IsFinite(point.Y) ||
                point.X is < -180 or > 180 || point.Y is < -90 or > 90 || !double.IsNaN(point.Z)) ||
            !boundary.IsValid || boundary.Area <= 0)
            throw new ArgumentException("El límite debe ser un MultiPolygon 2D válido y no vacío en EPSG:4326.",
                nameof(boundary));

        return boundary;
    }
}
