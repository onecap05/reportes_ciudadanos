namespace UrbanGo.Incident.Infrastructure.Persistence;

public sealed class CrewAudit
{
    public Guid Id { get; set; }
    public Guid CrewId { get; set; }
    public Guid MunicipalityId { get; set; }
    public Guid ActorId { get; set; }
    public long Revision { get; set; }
    public DateTimeOffset OccurredAt { get; set; }
    public string Snapshot { get; set; } = "";
}
