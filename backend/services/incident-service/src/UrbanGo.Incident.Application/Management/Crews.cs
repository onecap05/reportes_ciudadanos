using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Application.Management;

public sealed record CrewView(Guid Id, Guid MunicipalityId, string Name, Guid LeaderId, Guid[] MemberIds,
    bool IsActive, long Revision, Guid CreatedBy, DateTimeOffset CreatedAt, Guid UpdatedBy, DateTimeOffset UpdatedAt)
{
    public static CrewView From(Crew crew) => new(crew.Id, crew.MunicipalityId, crew.Name, crew.LeaderId,
        crew.Members.Select(member => member.WorkerId).Order().ToArray(), crew.IsActive, crew.Revision,
        crew.CreatedBy, crew.CreatedAt, crew.UpdatedBy, crew.UpdatedAt);
}

public interface ICrewStore
{
    Task<CrewView[]> ListAsync(Guid municipality, CancellationToken ct);
    Task<Crew?> LoadAsync(Guid municipality, Guid id, CancellationToken ct);
    void Add(Crew crew);
    Task SaveAsync(CancellationToken ct);
}
