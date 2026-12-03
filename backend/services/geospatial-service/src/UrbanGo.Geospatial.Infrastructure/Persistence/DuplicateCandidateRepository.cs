using Microsoft.EntityFrameworkCore;
using NetTopologySuite.Geometries;
using UrbanGo.Geospatial.Application.Incidents;
using UrbanGo.Geospatial.Domain.Incidents;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

internal sealed class DuplicateCandidateRepository(GeospatialDbContext db) : IDuplicateCandidateRepository
{
    public async Task<IReadOnlyList<ScoredDuplicate>> SearchAsync(DuplicateSearchQuery query, DuplicatePolicy policy,
        CancellationToken cancellationToken)
    {
        var center = SpatialIncidentRepository.CreatePoint(query.Center);
        var referenceTime = query.ReferenceTime;
        var since = referenceTime.AddDays(-policy.WindowDays);
        var rows = db.GeoIncidents.AsNoTracking().Where(incident =>
            incident.MunicipalityId == query.MunicipalityId && !incident.HasStatusConflict &&
            DuplicatePolicy.EligibleStatuses.Contains(incident.Status) && incident.CategoryCode == query.CategoryCode &&
            incident.CreatedAt >= since && incident.CreatedAt <= referenceTime &&
            db.Municipalities.Any(municipality => municipality.Id == incident.MunicipalityId && municipality.IsActive) &&
            EF.Property<Point>(incident, "LocationGeography").IsWithinDistance(center, policy.RadiusMeters));
        if (query.ExcludeIncidentId is Guid excluded)
            rows = rows.Where(incident => incident.IncidentId != excluded);

        return await rows.Select(incident => new DuplicateEvidence
            {
                IncidentId = incident.IncidentId,
                CategoryCode = incident.CategoryCode,
                Status = incident.Status,
                DistanceMeters = EF.Property<Point>(incident, "LocationGeography").Distance(center),
                AgeHours = (referenceTime - incident.CreatedAt).TotalHours
            })
            .Select(policy.Rank())
            .Where(match => match.Score >= policy.MinimumScore)
            .OrderByDescending(match => match.Score)
            .ThenBy(match => match.Evidence.DistanceMeters)
            .ThenBy(match => match.Evidence.AgeHours)
            .ThenBy(match => match.Evidence.IncidentId)
            .Take(query.Limit)
            .ToListAsync(cancellationToken);
    }
}
