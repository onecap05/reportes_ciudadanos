using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class ReportRepository(IncidentDbContext db) : IReportRepository
{
    internal const string FolioSequence = "report_folio_seq";
    private const string NextFolioSql = $"SELECT nextval('{FolioSequence}') AS \"Value\"";

    public Task<long> NextFolioNumberAsync(CancellationToken cancellationToken) => db.Database
        .SqlQueryRaw<long>(NextFolioSql)
        .SingleAsync(cancellationToken);

    public async Task<IReadOnlyList<CitizenReport>> ListAsync(Guid citizenId, int offset, int limit,
        CancellationToken cancellationToken) =>
        await Query(citizenId, offset: offset, limit: limit).ToListAsync(cancellationToken);

    public Task<CitizenReport?> FindAsync(Guid citizenId, Guid reportId, CancellationToken cancellationToken) =>
        Query(citizenId, reportId).SingleOrDefaultAsync(cancellationToken);

    public async Task<IReadOnlyList<PublicIncidentDetails>> PublicDetailsAsync(Guid[] incidentIds,
        CancellationToken cancellationToken)
    {
        var rows = await db.Incidents.AsNoTracking()
            .Where(incident => incidentIds.Contains(incident.Id) &&
                incident.Status != IncidentStatus.Rejected && incident.Status != IncidentStatus.Cancelled)
            .Select(incident => new
            {
                incident.Id,
                incident.MunicipalityId,
                incident.CategoryCode,
                incident.Latitude,
                incident.Longitude,
                incident.Status,
                incident.CreatedAt,
                Report = db.Reports.AsNoTracking().Where(report => report.IncidentId == incident.Id)
                    .OrderBy(report => report.CreatedAt).ThenBy(report => report.Id)
                    .Select(report => new
                    {
                        report.Title,
                        report.Folio,
                        report.Description,
                        report.CreatedAt,
                        report.Address
                    }).FirstOrDefault()
            })
            .Where(row => row.Report != null)
            .ToListAsync(cancellationToken);

        if (rows.Count == 0)
            return [];

        var ids = rows.Select(row => row.Id).ToArray();
        var changes = await db.StatusHistory.AsNoTracking()
            .Where(change => ids.Contains(change.IncidentId))
            .OrderBy(change => change.OccurredAt).ThenBy(change => change.IncidentRevision)
            .Select(change => new { change.IncidentId, change.NewStatus, change.OccurredAt })
            .ToListAsync(cancellationToken);
        var history = changes.GroupBy(change => change.IncidentId)
            .ToDictionary(group => group.Key, group => group.Select(change =>
                new PublicIncidentHistory(change.NewStatus, change.OccurredAt)).ToList());

        return rows.Select(row =>
        {
            var report = row.Report!;
            var address = report.Address is null ? null : new PublicIncidentAddress(
                PublicReportText.Sanitize(report.Address.Street), PublicReportText.Sanitize(report.Address.ExteriorNumber),
                PublicReportText.Sanitize(report.Address.Neighborhood), PublicReportText.Sanitize(report.Address.Municipality),
                PublicReportText.Sanitize(report.Address.State));
            var timeline = new List<PublicIncidentHistory>
            {
                new(IncidentStatus.Pending, row.CreatedAt)
            };
            if (history.TryGetValue(row.Id, out var changesForIncident))
                timeline.AddRange(changesForIncident);
            return new PublicIncidentDetails(row.Id, row.MunicipalityId, row.CategoryCode, row.Latitude,
                row.Longitude, row.Status, row.CreatedAt,
                new PublicReportContent(PublicReportText.SanitizeRequired(report.Title), report.Folio,
                    PublicReportText.Sanitize(report.Description) ?? "", report.CreatedAt, address),
                timeline);
        }).ToArray();
    }

    private IQueryable<CitizenReport> Query(Guid citizenId, Guid? reportId = null, int offset = 0, int? limit = null)
    {
        var reports = db.Reports.AsNoTracking().Where(report => report.CitizenId == citizenId);
        if (reportId is { } id)
            reports = reports.Where(report => report.Id == id);
        var rows = from report in reports
                   join incident in db.Incidents.AsNoTracking() on report.IncidentId equals incident.Id
                   select new { Report = report, Incident = incident };
        if (limit is { } size)
            rows = rows.OrderByDescending(row => row.Report.CreatedAt).ThenByDescending(row => row.Report.Id)
                .Skip(offset).Take(size);

        return rows.Select(row => new CitizenReport(row.Report.Id, row.Incident.Id, row.Report.Folio,
            row.Report.Title, row.Report.Description, row.Incident.CategoryCode, row.Incident.MunicipalityId,
            row.Report.Latitude ?? row.Incident.Latitude, row.Report.Longitude ?? row.Incident.Longitude,
            row.Report.CreatedAt, row.Incident.Status, row.Report.Address));
    }

}
