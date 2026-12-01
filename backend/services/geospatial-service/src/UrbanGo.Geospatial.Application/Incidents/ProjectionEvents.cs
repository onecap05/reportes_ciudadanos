using UrbanGo.Geospatial.Domain.Incidents;
using UrbanGo.Geospatial.Domain.Locations;
using UrbanGo.Shared.Contracts.Events;

namespace UrbanGo.Geospatial.Application.Incidents;

public enum ProjectionEventKind { Created, StatusChanged, Resolved }

public sealed record ProjectionEvent(Guid EventId, Guid IncidentId, Guid MunicipalityId, DateTimeOffset OccurredAt,
    ProjectionEventKind Kind, GeoIncidentStatus? Status = null, string? CategoryCode = null,
    GeographicCoordinates? Coordinates = null)
{
    public static ProjectionEvent From(IncidentCreatedV1 message)
    {
        if (!GeoIncident.IsCategoryCode(message.CategoryCode) ||
            !GeographicCoordinates.IsValidLatitude(message.Latitude) ||
            !GeographicCoordinates.IsValidLongitude(message.Longitude))
            throw new InvalidProjectionEvent("invalid_creation");

        return new(message.EventId, message.IncidentId, message.MunicipalityId, message.OccurredAt,
            ProjectionEventKind.Created, CategoryCode: message.CategoryCode,
            Coordinates: new GeographicCoordinates(message.Latitude, message.Longitude));
    }

    public static ProjectionEvent From(IncidentStatusChangedV1 message)
    {
        if (!GeoIncident.TryReadStatus(message.PreviousStatus, out _) ||
            !GeoIncident.TryReadStatus(message.NewStatus, out var status))
            throw new InvalidProjectionEvent("invalid_status");
        return new(message.EventId, message.IncidentId, message.MunicipalityId, message.OccurredAt,
            ProjectionEventKind.StatusChanged, status);
    }

    public static ProjectionEvent From(IncidentResolvedV1 message) =>
        new(message.EventId, message.IncidentId, message.MunicipalityId, message.OccurredAt,
            ProjectionEventKind.Resolved, GeoIncidentStatus.Resolved);
}

public sealed class InvalidProjectionEvent(string reason) : Exception(reason);

public interface IIncidentProjectionStore
{
    Task ApplyAsync(ProjectionEvent message, CancellationToken cancellationToken);
}

public sealed class IncidentProjection(IIncidentProjectionStore store)
{
    public Task ProcessAsync(ProjectionEvent message, CancellationToken cancellationToken)
    {
        if (message.EventId == Guid.Empty || message.IncidentId == Guid.Empty || message.MunicipalityId == Guid.Empty ||
            message.OccurredAt == default)
            throw new InvalidProjectionEvent("invalid_identity_or_timestamp");

        // PostgreSQL timestamptz stores microseconds; compare and deduplicate at the same precision.
        var ticks = message.OccurredAt.UtcTicks;
        var timestamp = new DateTimeOffset(ticks - ticks % TimeSpan.TicksPerMicrosecond, TimeSpan.Zero);
        return store.ApplyAsync(message with { OccurredAt = timestamp }, cancellationToken);
    }
}
