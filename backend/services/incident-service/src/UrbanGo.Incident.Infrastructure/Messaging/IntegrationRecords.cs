using UrbanGo.Incident.Application.Messaging;

namespace UrbanGo.Incident.Infrastructure.Messaging;

internal sealed class OutboxEvent
{
    private OutboxEvent() { }

    public OutboxEvent(OutgoingIncidentEvent message)
    {
        EventId = message.EventId;
        IncidentId = message.IncidentId;
        Revision = message.Revision;
        Position = message.Position;
        Type = message.Type;
        Payload = message.Payload;
        OccurredAt = message.OccurredAt;
        NextAttemptAt = message.OccurredAt;
    }

    public Guid EventId { get; private set; }
    public Guid IncidentId { get; private set; }
    public long Revision { get; private set; }
    public int Position { get; private set; }
    public string Type { get; private set; } = null!;
    public string Payload { get; private set; } = null!;
    public DateTimeOffset OccurredAt { get; private set; }
    public DateTimeOffset NextAttemptAt { get; private set; }
    public DateTimeOffset? PublishedAt { get; private set; }
    public int Attempts { get; private set; }
    public string? LastError { get; private set; }

    public void Failed(DateTimeOffset now, string error)
    {
        AddAttempt();
        LastError = error;
        NextAttemptAt = now.AddSeconds(Math.Min(300, 1 << Math.Min(Attempts, 9)));
    }

    public void Published(DateTimeOffset now)
    {
        AddAttempt();
        PublishedAt = now;
    }

    private void AddAttempt() => Attempts = Attempts < int.MaxValue ? Attempts + 1 : Attempts;
}

internal sealed class CommunityInboxEntry
{
    public Guid EventId { get; private set; }
    public Guid IncidentId { get; private set; }
    public Guid MunicipalityId { get; private set; }
    public long Revision { get; private set; }
    public DateTimeOffset ReceivedAt { get; private set; }
}

internal sealed class IncidentCommunityPriority
{
    public Guid IncidentId { get; private set; }
    public Guid MunicipalityId { get; private set; }
    public long Revision { get; private set; }
    public int Score { get; private set; }
    public string Level { get; private set; } = null!;
    public DateTimeOffset OccurredAt { get; private set; }
}
