using UrbanGo.Shared.Contracts.Events;
namespace UrbanGo.Notification.Application;
public sealed record NotificationItem(Guid Id,Guid IncidentId,Guid MunicipalityId,string Kind,
    string Title,string Message,DateTimeOffset CreatedAt,DateTimeOffset? ReadAt);
public sealed record NotificationPreferences(bool StatusUpdates);
public interface INotificationStore
{
    Task ApplyAsync(IncidentNotificationRequestedV1 evt,CancellationToken ct);
    Task<IReadOnlyList<NotificationItem>> ListAsync(Guid user,bool unreadOnly,int limit,int offset,CancellationToken ct,Guid? municipalityId=null);
    Task<NotificationItem?> GetAsync(Guid user,Guid id,CancellationToken ct);
    Task<int> MarkReadAsync(Guid user,Guid[] ids,CancellationToken ct);
    Task<NotificationPreferences> PreferencesAsync(Guid user,CancellationToken ct);
    Task SetPreferencesAsync(Guid user,bool statusUpdates,CancellationToken ct);
}
