using System.Text.Json;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Shared.Contracts.Events;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Application.Messaging;

public sealed record OutgoingIncidentEvent(Guid EventId, Guid IncidentId, long Revision, int Position,
    string Type, string Payload, DateTimeOffset OccurredAt);

public interface IIncidentOutbox
{
    void Add(OutgoingIncidentEvent message);
}

public sealed class IncidentEvents(IIncidentOutbox outbox)
{
    private static readonly JsonSerializerOptions WireJson = new(JsonSerializerDefaults.Web);

    public void ReportAdded(IncidentAggregate incident, bool created)
    {
        var position = 0;
        if (created)
        {
            var eventId = Guid.NewGuid();
            var creation = new IncidentCreatedV1(eventId, incident.CreatedAt, incident.Id, incident.MunicipalityId,
                incident.CategoryCode, incident.Latitude, incident.Longitude);
            Record(incident, position++, eventId, creation.OccurredAt, creation);
        }

        var authors = incident.Reports.Select(report => report.CitizenId).Distinct().Order().ToArray();
        Snapshot(incident, authors, incident.UpdatedAt, position++);
        if (created)
            Notify(incident, authors.Single(), "incident-created", incident.CreatedAt, position);
    }

    public void StatusChanged(IncidentAggregate incident, IncidentStatusHistory change, Guid[] authors, WorkOrder? assignment = null, Guid[]? recipients = null)
    {
        var position = 0;
        var status = new IncidentStatusChangedV1(change.Id, change.OccurredAt, incident.Id, incident.MunicipalityId,
            change.PreviousStatus.ToString(), change.NewStatus.ToString());
        Record(incident, position++, status.EventId, status.OccurredAt, status);

        var resolved = change.NewStatus == IncidentStatus.Resolved;
        if (resolved)
        {
            var resolution = new IncidentResolvedV1(Guid.NewGuid(), change.OccurredAt, incident.Id, incident.MunicipalityId);
            Record(incident, position++, resolution.EventId, resolution.OccurredAt, resolution);
        }

        if (authors.Length != 0 && Open(change.PreviousStatus) != Open(change.NewStatus))
            Snapshot(incident, authors, change.OccurredAt, position++);

        foreach (var author in authors.Distinct().Order())
        {
            if (!(recipients ?? (assignment is null ? [] : new[] { assignment.WorkerId })).Contains(author))
                Notify(incident, author, resolved ? "incident-resolved" : "status-changed", change.OccurredAt, position++);
        }

        if (assignment is not null)
            foreach (var recipient in (recipients ?? new[] { assignment.WorkerId }).Distinct().Order())
                Notify(incident, recipient, "work-assigned", change.OccurredAt, position++);
    }

    public void Reassigned(IncidentAggregate incident, Guid[] recipients)
    {
        var position = 0;
        foreach (var recipient in recipients.Distinct().Order())
            Notify(incident, recipient, "work-assigned", incident.UpdatedAt, position++);
    }

    private void Snapshot(IncidentAggregate incident, Guid[] authors, DateTimeOffset at, int position)
    {
        var message = new IncidentCommunitySnapshotV1(Guid.NewGuid(), at, incident.Id, incident.MunicipalityId,
            incident.Revision, Open(incident.Status), authors);
        Record(incident, position, message.EventId, at, message);
    }

    private void Notify(IncidentAggregate incident, Guid recipient, string kind, DateTimeOffset at, int position)
    {
        var message = new IncidentNotificationRequestedV1(Guid.NewGuid(), at, recipient, incident.Id, incident.MunicipalityId, kind);
        Record(incident, position, message.EventId, at, message);
    }

    private void Record<T>(IncidentAggregate incident, int position, Guid eventId, DateTimeOffset at, T message) =>
        outbox.Add(new(eventId, incident.Id, incident.Revision, position, typeof(T).Name,
            JsonSerializer.Serialize(message, WireJson), at));

    private static bool Open(IncidentStatus status) =>
        status is IncidentStatus.Pending or IncidentStatus.InReview or IncidentStatus.Assigned or IncidentStatus.InProgress;
}
