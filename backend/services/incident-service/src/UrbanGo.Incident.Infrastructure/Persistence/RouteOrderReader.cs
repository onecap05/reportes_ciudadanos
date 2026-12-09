using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Application.Management;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class RouteOrderReader(IncidentDbContext db) : IRouteOrderReader
{
    public async Task<IReadOnlyList<RouteOrder>> ReadAsync(Guid municipalityId, IReadOnlyList<Guid> orderIds, CancellationToken ct)
    {
        var ids = orderIds.ToArray();
        return await (from order in db.WorkOrders.AsNoTracking()
            join incident in db.Incidents.AsNoTracking()
                on new { order.IncidentId, order.MunicipalityId } equals new { IncidentId = incident.Id, incident.MunicipalityId }
            where order.MunicipalityId == municipalityId && ids.Contains(order.Id) &&
                (order.CrewId == null || db.Set<UrbanGo.Incident.Domain.Incidents.Crew>().Any(crew => crew.Id == order.CrewId && crew.IsActive && crew.LeaderId == order.WorkerId))
            select new RouteOrder(order.Id, incident.Id, order.WorkerId, order.Status, incident.Status,
                incident.Latitude, incident.Longitude, order.CrewId)).ToArrayAsync(ct);
    }
}
