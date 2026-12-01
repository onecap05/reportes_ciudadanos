using Microsoft.EntityFrameworkCore;
using NetTopologySuite;
using NetTopologySuite.Geometries;
using UrbanGo.Geospatial.Application.Incidents;
using UrbanGo.Geospatial.Domain.Entities;
using UrbanGo.Geospatial.Domain.Incidents;
using UrbanGo.Geospatial.Domain.Locations;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

internal sealed class SpatialIncidentRepository(GeospatialDbContext db) : ISpatialIncidentRepository
{
    private static readonly GeometryFactory Wgs84 =
        NtsGeometryServices.Instance.CreateGeometryFactory(srid: Municipality.BoundarySrid);

    internal static Point CreatePoint(GeographicCoordinates coordinates) =>
        Wgs84.CreatePoint(new Coordinate(coordinates.Longitude, coordinates.Latitude));

    public async Task<SpatialIncidentPage> NearbyAsync(NearbyQuery query, CancellationToken cancellationToken)
    {
        var center = CreatePoint(query.Center);
        var rows = await Visible(query.Filters)
            .Where(item => EF.Property<Point>(item, "LocationGeography").IsWithinDistance(center, query.RadiusMeters))
            .Select(item => new { Incident = item, Distance = EF.Property<Point>(item, "LocationGeography").Distance(center) })
            .OrderBy(item => item.Distance).ThenBy(item => item.Incident.IncidentId)
            .Take(query.Filters.Limit)
            .Select(item => new SpatialIncident(item.Incident.IncidentId, item.Incident.MunicipalityId,
                item.Incident.CategoryCode, item.Incident.Status, item.Incident.Location, item.Distance))
            .ToListAsync(cancellationToken);
        return new(rows);
    }

    public async Task<SpatialIncidentPage> InBoundsAsync(BoundsQuery query, CancellationToken cancellationToken)
    {
        var window = Wgs84.ToGeometry(new Envelope(query.West, query.East, query.South, query.North));
        var incidents = Visible(query.Filters).Where(item => item.Location.Intersects(window));
        if (query.After is Guid cursor)
            incidents = incidents.Where(item => item.IncidentId.CompareTo(cursor) > 0);

        var rows = await incidents.OrderBy(item => item.IncidentId).Take(query.Filters.Limit + 1)
            .Select(item => new SpatialIncident(item.IncidentId, item.MunicipalityId,
                item.CategoryCode, item.Status, item.Location, null))
            .ToListAsync(cancellationToken);
        if (rows.Count <= query.Filters.Limit)
            return new(rows);
        rows.RemoveAt(rows.Count - 1);
        return new(rows, rows[^1].IncidentId);
    }

    private IQueryable<GeoIncident> Visible(IncidentFilters filters)
    {
        var rows = db.GeoIncidents.AsNoTracking()
            .Where(item => !item.HasStatusConflict && GeoIncident.PublicStatuses.Contains(item.Status) &&
                db.Municipalities.Any(municipality => municipality.Id == item.MunicipalityId && municipality.IsActive));
        if (filters.MunicipalityId is Guid municipalityId)
            rows = rows.Where(item => item.MunicipalityId == municipalityId);
        if (filters.CategoryCode is string categoryCode)
            rows = rows.Where(item => item.CategoryCode == categoryCode);
        if (filters.Status is GeoIncidentStatus status)
            rows = rows.Where(item => item.Status == status);
        return rows;
    }
}
