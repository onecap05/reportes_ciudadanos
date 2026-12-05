using Microsoft.EntityFrameworkCore;
using Npgsql;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class ReportSubmissionStore(IncidentDbContext db, IReportRepository reports) : IReportSubmissionStore
{
    internal const string UniqueSubmission = "IX_reports_CitizenId_SubmissionId";

    public async Task<HashSet<Guid>> EligibleTargetsAsync(Guid municipalityId, string categoryCode, Guid[] ids,
        CancellationToken cancellationToken) =>
        (await db.Incidents.Where(row => ids.Contains(row.Id) && row.MunicipalityId == municipalityId &&
            row.CategoryCode == categoryCode && (row.Status == IncidentStatus.Pending || row.Status == IncidentStatus.InReview))
            .Select(row => row.Id).ToListAsync(cancellationToken)).ToHashSet();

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
