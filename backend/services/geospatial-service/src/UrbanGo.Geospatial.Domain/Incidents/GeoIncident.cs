using NetTopologySuite.Geometries;
using UrbanGo.Geospatial.Domain.Entities;
using UrbanGo.Geospatial.Domain.Locations;

namespace UrbanGo.Geospatial.Domain.Incidents;

public enum GeoIncidentStatus { Pending, InReview, Assigned, InProgress, Resolved, Rejected, Cancelled }

public sealed class GeoIncident
{
    public const int MaxCategoryLength = 64;
    private GeoIncident() { }

    public GeoIncident(Guid id, Guid municipalityId, string categoryCode, Point location, DateTimeOffset occurredAt)
    {
        if (id == Guid.Empty || municipalityId == Guid.Empty || !IsCategoryCode(categoryCode) ||
            location.IsEmpty || location.SRID != Municipality.BoundarySrid ||
            !GeographicCoordinates.IsValidLongitude(location.X) || !GeographicCoordinates.IsValidLatitude(location.Y) ||
            !double.IsNaN(location.Z) || occurredAt == default)
            throw new ArgumentException("Proyección de incidente inválida.");

        IncidentId = id;
        MunicipalityId = municipalityId;
        CategoryCode = categoryCode;
        Location = location;
        CreatedAt = UpdatedAt = occurredAt.ToUniversalTime();
        LastEventAt = CreatedAt;
        Status = GeoIncidentStatus.Pending;
    }

    public Guid IncidentId { get; private set; }
    public Guid MunicipalityId { get; private set; }
    public string CategoryCode { get; private set; } = null!;
    public GeoIncidentStatus Status { get; private set; }
    public Point Location { get; private set; } = null!;
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }
    public DateTimeOffset? LastEventAt { get; private set; }
    public bool HasStatusConflict { get; private set; }

    public void ApplyLatestStatus(DateTimeOffset occurredAt, IReadOnlyList<GeoIncidentStatus> statuses)
    {
        LastEventAt = UpdatedAt = occurredAt.ToUniversalTime();
        HasStatusConflict = statuses.Count > 1;
        if (HasStatusConflict)
            Status = GeoIncidentStatus.Pending;
        else
            Status = statuses[0];
    }

    public static bool IsCategoryCode(string? value) =>
        value is { Length: > 0 and <= MaxCategoryLength } &&
        char.IsAsciiLetterOrDigit(value[0]) &&
        value.All(character => char.IsAsciiLetterOrDigit(character) || character is '-' or '_');

    public static bool TryReadStatus(string? value, out GeoIncidentStatus status) =>
        Enum.TryParse(value, ignoreCase: true, out status) && Enum.IsDefined(status) &&
        string.Equals(value, status.ToString(), StringComparison.OrdinalIgnoreCase);

    public static readonly IReadOnlyList<GeoIncidentStatus> PublicStatuses = Array.AsReadOnly(
        new[] { GeoIncidentStatus.Pending, GeoIncidentStatus.InReview, GeoIncidentStatus.Assigned,
            GeoIncidentStatus.InProgress, GeoIncidentStatus.Resolved });

    public static readonly IReadOnlyList<GeoIncidentStatus> PublicAnalysisStatuses = Array.AsReadOnly(
        new[] { GeoIncidentStatus.InReview, GeoIncidentStatus.Assigned, GeoIncidentStatus.InProgress,
            GeoIncidentStatus.Resolved });
}
