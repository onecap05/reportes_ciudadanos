namespace UrbanGo.Incident.Domain.Incidents;

public sealed class Report
{
    private Report() { }

    internal Report(Guid id, string folio, Guid citizenId, Guid incidentId, string title, string description,
        DateTimeOffset createdAt)
    {
        Id = IncidentData.RequiredId(id, nameof(id));
        Folio = IncidentData.RequiredText(folio, nameof(folio));
        CitizenId = IncidentData.RequiredId(citizenId, nameof(citizenId));
        IncidentId = IncidentData.RequiredId(incidentId, nameof(incidentId));
        Title = IncidentData.RequiredText(title, nameof(title));
        Description = IncidentData.RequiredText(description, nameof(description));
        CreatedAt = IncidentData.RequiredUtc(createdAt, nameof(createdAt));
    }

    public Guid Id { get; private set; }
    public string Folio { get; private set; } = null!;
    public Guid CitizenId { get; private set; }
    public Guid IncidentId { get; private set; }
    public string Title { get; private set; } = null!;
    public string Description { get; private set; } = null!;
    public DateTimeOffset CreatedAt { get; private set; }
}
