namespace UrbanGo.Identity.Domain.Entities;

public sealed class PersonnelInvitation
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid MunicipalityId { get; init; }
    public Guid IssuerId { get; set; }
    public string Role { get; init; } = "";
    public string Email { get; init; } = "";
    public string NormalizedEmail { get; init; } = "";
    public string TokenHash { get; set; } = "";
    public DateTimeOffset SentAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? AcceptedAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
    public string Delivery { get; set; } = "pending";
}
