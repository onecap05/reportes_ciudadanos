namespace UrbanGo.Shared.Contracts.Security;

public sealed record PersonnelInvitationMail(Guid Id, string Email, string Link, DateTimeOffset IssuedAt)
{
    public const string Purpose = "urbango.internal.personnel-invitation.v1";
}
