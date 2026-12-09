namespace UrbanGo.Incident.Domain.Incidents;

public sealed class Crew
{
    public const int MaxNameLength = 80;
    public const int MaxMembers = 100;
    private readonly List<CrewMember> _members = [];
    private Crew() { }

    public Crew(Guid id, Guid municipality, string name, Guid leader, Guid[] members, Guid actor, DateTimeOffset at)
    {
        Id = IncidentData.RequiredId(id, nameof(id));
        MunicipalityId = IncidentData.RequiredId(municipality, nameof(municipality));
        CreatedBy = IncidentData.RequiredId(actor, nameof(actor));
        CreatedAt = IncidentData.RequiredUtc(at, nameof(at));
        IsActive = true;
        Edit(name, leader, members, actor, at);
    }

    public Guid Id { get; private set; }
    public Guid MunicipalityId { get; private set; }
    public string Name { get; private set; } = string.Empty;
    public string NameKey { get; private set; } = string.Empty;
    public Guid LeaderId { get; private set; }
    public bool IsActive { get; private set; }
    public Guid CreatedBy { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public Guid UpdatedBy { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }
    public long Revision { get; private set; }
    public IReadOnlyList<CrewMember> Members => _members.AsReadOnly();

    public static bool Valid(string? name, Guid leader, Guid[]? members) =>
        !string.IsNullOrWhiteSpace(name) && name.Trim().Length <= MaxNameLength &&
        leader != Guid.Empty && members is { Length: > 0 and <= MaxMembers } &&
        members.All(id => id != Guid.Empty) && members.Distinct().Count() == members.Length && members.Contains(leader);

    public void Edit(string name, Guid leader, Guid[] members, Guid actor, DateTimeOffset at)
    {
        if (!Valid(name, leader, members)) throw new ArgumentException("La cuadrilla debe tener nombre, responsable e integrantes únicos.");
        Name = name.Trim();
        NameKey = Name.ToUpperInvariant();
        LeaderId = leader;
        _members.RemoveAll(member => !members.Contains(member.WorkerId));
        foreach (var id in members.Where(id => _members.All(member => member.WorkerId != id)))
            _members.Add(new CrewMember(Id, id));
        Touch(actor, at);
    }

    public void SetActive(bool active, Guid actor, DateTimeOffset at)
    {
        if (IsActive == active) return;
        IsActive = active;
        Touch(actor, at);
    }

    private void Touch(Guid actor, DateTimeOffset at)
    {
        UpdatedBy = IncidentData.RequiredId(actor, nameof(actor));
        var now = IncidentData.RequiredUtc(at, nameof(at));
        UpdatedAt = now < UpdatedAt ? UpdatedAt : now;
        Revision = checked(Revision + 1);
    }
}

public sealed class CrewMember
{
    private CrewMember() { }
    internal CrewMember(Guid crewId, Guid workerId) { CrewId = crewId; WorkerId = workerId; }
    public Guid CrewId { get; private set; }
    public Guid WorkerId { get; private set; }
}
