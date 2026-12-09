namespace UrbanGo.Incident.Domain.Incidents;

public sealed class Report
{
    public const int MaxTitleLength = 160;
    public const int MaxDescriptionLength = 500;

    private Report() { }

    internal Report(Guid id, string folio, Guid citizenId, Guid incidentId, string title, string description,
        DateTimeOffset createdAt, Guid? submissionId, string? submissionFingerprint,
        double? latitude, double? longitude, ReportAddress? address)
    {
        Id = IncidentData.RequiredId(id, nameof(id));
        Folio = IncidentData.RequiredText(folio, nameof(folio));
        CitizenId = IncidentData.RequiredId(citizenId, nameof(citizenId));
        IncidentId = IncidentData.RequiredId(incidentId, nameof(incidentId));
        if (!IsValidTitle(title))
            throw new ArgumentException($"El título debe contener texto y tener hasta {MaxTitleLength} caracteres.", nameof(title));
        if (!IsValidDescription(description))
            throw new ArgumentException($"La descripción debe contener texto y tener hasta {MaxDescriptionLength} caracteres.", nameof(description));
        Title = title;
        Description = description;
        CreatedAt = IncidentData.RequiredUtc(createdAt, nameof(createdAt));
        if (submissionId is null ? submissionFingerprint is not null
            : submissionId == Guid.Empty || submissionFingerprint is not { Length: 64 })
            throw new ArgumentException("La clave de envío requiere su huella.", nameof(submissionId));
        SubmissionId = submissionId;
        SubmissionFingerprint = submissionFingerprint;
        if (latitude.HasValue != longitude.HasValue ||
            (latitude is { } lat && (!Incident.IsValidLatitude(lat) || !Incident.IsValidLongitude(longitude!.Value))))
            throw new ArgumentException("Las coordenadas del reporte no son válidas.", nameof(latitude));
        if (address?.IsValid() == false)
            throw new ArgumentException("La dirección del reporte no es válida.", nameof(address));
        Latitude = latitude;
        Longitude = longitude;
        Address = address?.Normalize();
    }

    public Guid Id { get; private set; }
    public string Folio { get; private set; } = null!;
    public Guid CitizenId { get; private set; }
    public Guid IncidentId { get; private set; }
    public string Title { get; private set; } = null!;
    public string Description { get; private set; } = null!;
    public DateTimeOffset CreatedAt { get; private set; }
    public Guid? SubmissionId { get; private set; }
    public string? SubmissionFingerprint { get; private set; }
    public double? Latitude { get; private set; }
    public double? Longitude { get; private set; }
    public ReportAddress? Address { get; private set; }

    public static bool IsValidTitle(string? value) => IsValidText(value, MaxTitleLength);
    public static bool IsValidDescription(string? value) => IsValidText(value, MaxDescriptionLength);

    private static bool IsValidText(string? value, int maxLength) =>
        !string.IsNullOrWhiteSpace(value) && value.Length <= maxLength && !value.Contains('\0');
}
