using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Application.Reports;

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
