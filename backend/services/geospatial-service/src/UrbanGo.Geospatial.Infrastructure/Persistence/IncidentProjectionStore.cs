using Microsoft.EntityFrameworkCore;
using UrbanGo.Geospatial.Application.Incidents;
using UrbanGo.Geospatial.Application.Locations;
using UrbanGo.Geospatial.Domain.Incidents;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

internal sealed class IncidentProjectionStore(GeospatialDbContext db, LocationValidation territories, TimeProvider clock)
    : IIncidentProjectionStore
{
    public async Task ApplyAsync(ProjectionEvent message, CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var lockKey = $"geo-incident:{message.IncidentId:D}";
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({lockKey}, 0))",
            cancellationToken);

        var original = await db.IncidentInbox.AsNoTracking()
            .SingleOrDefaultAsync(item => item.EventId == message.EventId, cancellationToken);
        if (original is not null)
        {
            if (original.IncidentId != message.IncidentId || original.MunicipalityId != message.MunicipalityId ||
                original.OccurredAt != message.OccurredAt || original.Status != message.Status)
                throw new InvalidProjectionEvent("event_id_reused");
            if (message.Kind == ProjectionEventKind.Created)
            {
                var stored = await db.GeoIncidents.AsNoTracking()
                    .SingleOrDefaultAsync(item => item.IncidentId == message.IncidentId, cancellationToken);
                if (stored is null || !MatchesCreation(stored, message))
                    throw new InvalidProjectionEvent("event_id_reused");
            }
            await transaction.CommitAsync(cancellationToken);
            return;
        }

        var incident = await db.GeoIncidents
            .SingleOrDefaultAsync(item => item.IncidentId == message.IncidentId, cancellationToken);
        if (incident is not null && incident.MunicipalityId != message.MunicipalityId)
            throw new InvalidProjectionEvent("municipality_mismatch");

        if (message.Kind == ProjectionEventKind.Created)
        {
            if (incident is null)
            {
                var coordinates = message.Coordinates!.Value;
                var location = await territories.ValidateAsync(coordinates, cancellationToken);
                if (location.Municipality?.Id != message.MunicipalityId)
                    throw new InvalidProjectionEvent("invalid_territory");
                incident = new GeoIncident(message.IncidentId, message.MunicipalityId, message.CategoryCode!,
                    SpatialIncidentRepository.CreatePoint(coordinates), message.OccurredAt);
                db.GeoIncidents.Add(incident);
            }
            else if (!MatchesCreation(incident, message))
                throw new InvalidProjectionEvent("immutable_creation_mismatch");
        }
        else if (incident is null && !await db.Municipalities.AnyAsync(
            item => item.Id == message.MunicipalityId, cancellationToken))
            throw new InvalidProjectionEvent("unknown_municipality");

        db.IncidentInbox.Add(new ProjectionInboxEntry(message.EventId, message.IncidentId, message.MunicipalityId,
            message.OccurredAt, message.Status, clock.GetUtcNow()));
        await db.SaveChangesAsync(cancellationToken);

        if (incident is not null && (message.Kind == ProjectionEventKind.Created || incident.LastEventAt is null ||
            message.OccurredAt >= incident.LastEventAt))
        {
            await ApplyLatestStatusAsync(incident, cancellationToken);
            await db.SaveChangesAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
    }

    private static bool MatchesCreation(GeoIncident incident, ProjectionEvent message) =>
        incident.CategoryCode == message.CategoryCode && incident.CreatedAt == message.OccurredAt &&
        incident.Location.X == message.Coordinates!.Value.Longitude &&
        incident.Location.Y == message.Coordinates.Value.Latitude;

    private async Task ApplyLatestStatusAsync(GeoIncident incident, CancellationToken cancellationToken)
    {
        var updates = db.IncidentInbox.AsNoTracking()
            .Where(item => item.IncidentId == incident.IncidentId && item.MunicipalityId == incident.MunicipalityId &&
                item.Status != null && item.OccurredAt >= incident.CreatedAt);
        var latest = await updates.Select(item => (DateTimeOffset?)item.OccurredAt).MaxAsync(cancellationToken);
        if (latest is null)
            return;
        var statuses = await updates.Where(item => item.OccurredAt == latest)
            .Select(item => item.Status!.Value).Distinct().Take(2).ToListAsync(cancellationToken);
        incident.ApplyLatestStatus(latest.Value, statuses);
    }
}
