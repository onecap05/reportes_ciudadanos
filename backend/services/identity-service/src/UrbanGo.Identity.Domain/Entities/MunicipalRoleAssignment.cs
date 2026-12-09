namespace UrbanGo.Identity.Domain.Entities;

public sealed class MunicipalRoleAssignment
{
    public Guid UserId { get; private set; }
    public Guid MunicipalityId { get; private set; }
    public string Role { get; private set; } = null!;
    public DateTimeOffset AssignedAt { get; private set; }
    public Guid? AssignedBy { get; private set; }
    public bool IsSuspended { get; private set; }
    public void Suspend() => IsSuspended = true;
    public void Resume() => IsSuspended = false;
    private MunicipalRoleAssignment() { }
    public MunicipalRoleAssignment(Guid userId, Guid municipalityId, string role, Guid assignedBy)
    {
        UserId = userId; MunicipalityId = municipalityId;
        Role = role; AssignedBy = assignedBy; AssignedAt = DateTimeOffset.UtcNow;
    }
}
