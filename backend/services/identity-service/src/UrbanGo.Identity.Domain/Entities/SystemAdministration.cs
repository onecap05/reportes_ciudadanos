namespace UrbanGo.Identity.Domain.Entities;

public sealed class SystemAdministrator
{
    public Guid UserId { get; init; }
    public DateTimeOffset GrantedAt { get; init; }
}

public sealed class AdministrativeAudit
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid? ActorId { get; init; }
    public Guid? ResourceId { get; init; }
    public Guid? MunicipalityId { get; init; }
    public string Action { get; init; } = "";
    public string Result { get; set; } = "ok";
    public string CorrelationId { get; init; } = "";
    public DateTimeOffset OccurredAt { get; init; } = DateTimeOffset.UtcNow;
}

public sealed class MunicipalityIncorporation
{
    public string Code { get; init; } = "";
    public Guid Id { get; init; } = Guid.NewGuid();
    public DateTimeOffset RequestedAt { get; init; } = DateTimeOffset.UtcNow;
}
