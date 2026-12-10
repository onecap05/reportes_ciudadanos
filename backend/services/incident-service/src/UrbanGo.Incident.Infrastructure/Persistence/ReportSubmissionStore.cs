using Microsoft.EntityFrameworkCore;
using Npgsql;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class ReportSubmissionStore(IncidentDbContext db, IReportRepository reports) : IReportSubmissionStore
{
    internal const string UniqueSubmission = "IX_reports_CitizenId_SubmissionId";

    public async Task<Dictionary<Guid, PublicCandidateDetails>> EligibleTargetsAsync(Guid municipalityId,
        string categoryCode, Guid[] ids, CancellationToken cancellationToken)
    {
        var rows = await db.Incidents.AsNoTracking()
            .Where(incident => ids.Contains(incident.Id) && incident.MunicipalityId == municipalityId &&
                incident.CategoryCode == categoryCode &&
                (incident.Status == IncidentStatus.Pending || incident.Status == IncidentStatus.InReview))
            .Select(incident => new
            {
                incident.Id,
                Report = db.Reports.AsNoTracking().Where(report => report.IncidentId == incident.Id)
                    .OrderBy(report => report.CreatedAt).ThenBy(report => report.Id)
                    .Select(report => new
                    {
                        report.Title,
                        report.Folio,
                        report.Address
                    }).FirstOrDefault()
            })
            .Where(row => row.Report != null)
            .ToListAsync(cancellationToken);

        return rows.ToDictionary(row => row.Id, row =>
        {
            var report = row.Report!;
            var address = report.Address is null ? null : new PublicIncidentAddress(
                PublicReportText.Sanitize(report.Address.Street),
                PublicReportText.Sanitize(report.Address.ExteriorNumber),
                PublicReportText.Sanitize(report.Address.Neighborhood),
                PublicReportText.Sanitize(report.Address.Municipality),
                PublicReportText.Sanitize(report.Address.State));
            return new PublicCandidateDetails(PublicReportText.SanitizeRequired(report.Title), report.Folio, address);
        });
    }

    public async Task<ReportSubmission?> FindAsync(Guid citizenId, Guid submissionId, CancellationToken cancellationToken)
    {
        var row = await db.Reports.AsNoTracking().Where(report => report.CitizenId == citizenId && report.SubmissionId == submissionId)
            .Select(report => new { report.Id, report.SubmissionFingerprint }).SingleOrDefaultAsync(cancellationToken);
        if (row is null) return null;
        var report = await reports.FindAsync(citizenId, row.Id, cancellationToken);
        return report is null ? null : new(report, row.SubmissionFingerprint!);
    }

    public async Task<bool> TrySaveAsync(CancellationToken cancellationToken)
    {
        try
        {
            await IncidentWriteTransaction.SaveAsync(db, cancellationToken);
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            db.ChangeTracker.Clear();
            return false;
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: UniqueSubmission })
        {
            db.ChangeTracker.Clear();
            return false;
        }
    }
}
