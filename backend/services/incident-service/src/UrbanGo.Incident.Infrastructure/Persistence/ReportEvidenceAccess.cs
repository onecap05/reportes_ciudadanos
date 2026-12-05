using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Evidence;

namespace UrbanGo.Incident.Infrastructure.Persistence;

public sealed class ReportEvidenceAccess(IncidentDbContext db, IEvidenceObjectStore objects, EvidenceLimits limits, TimeProvider clock)
    : IReportEvidenceAccess, IOperationalEvidence
{
    public Task<bool> OwnsReportAsync(Guid citizenId, Guid reportId, CancellationToken cancellationToken) =>
        db.Reports.AnyAsync(row => row.Id == reportId && row.CitizenId == citizenId, cancellationToken);

    public async Task<IReadOnlyList<EvidenceMetadata>?> ListAsync(Guid citizenId, Guid reportId, CancellationToken cancellationToken)
    {
        if (!await OwnsReportAsync(citizenId, reportId, cancellationToken)) return null;

        var rows = await ReadyForOwner(citizenId, reportId).OrderBy(row => row.CreatedAt)
            .ThenBy(row => row.Id).ToListAsync(cancellationToken);
        return rows.Select(Metadata).ToArray();
    }

    public async Task<EvidenceDownload?> DownloadAsync(Guid citizenId, Guid reportId, Guid evidenceId,
        CancellationToken cancellationToken)
    {
        var row = await ReadyForOwner(citizenId, reportId).SingleOrDefaultAsync(item => item.Id == evidenceId, cancellationToken);
        return await ReadObjectAsync(row, cancellationToken);
    }

    public async Task<Page<EvidenceMetadata>?> ListAsync(EvidenceTarget target, PageRequest page, CancellationToken ct)
    {
        var incident = await AuthorizedIncidentAsync(target, ct);
        if (incident is null) return null;
        var rows = await WorkflowStore.PaginateAsync(ReadyForIncident(incident.Value, target)
            .OrderBy(row => row.CreatedAt).ThenBy(row => row.Id), page, ct);
        return new(rows.Items.Select(Metadata).ToArray(), rows.NextOffset);
    }

    public async Task<EvidenceDownload?> DownloadAsync(EvidenceTarget target, Guid evidenceId, CancellationToken ct)
    {
        var incident = await AuthorizedIncidentAsync(target, ct);
        if (incident is null) return null;
        var row = await ReadyForIncident(incident.Value, target).SingleOrDefaultAsync(item => item.Id == evidenceId, ct);
        return await ReadObjectAsync(row, ct);
    }

    private async Task<EvidenceDownload?> ReadObjectAsync(ReportEvidence? row, CancellationToken cancellationToken)
    {
        if (row is null) return null;
        return new(Metadata(row), await objects.GetAsync(row.ObjectKey, row.Size, cancellationToken));
    }

    private async Task<Guid?> AuthorizedIncidentAsync(EvidenceTarget target, CancellationToken ct) => target switch
    {
        EvidenceTarget.Municipal municipal => await db.Incidents.AsNoTracking()
            .Where(row => row.Id == municipal.IncidentId && row.MunicipalityId == municipal.MunicipalityId
                && row.Reports.Any(report => report.Id == municipal.ReportId))
            .Select(row => (Guid?)row.Id).SingleOrDefaultAsync(ct),
        EvidenceTarget.Worker worker => await db.WorkOrders.AsNoTracking()
            .Where(row => row.Id == worker.OrderId && row.MunicipalityId == worker.MunicipalityId && row.WorkerId == worker.WorkerId)
            .Select(row => (Guid?)row.IncidentId).SingleOrDefaultAsync(ct),
        _ => null
    };

    private IQueryable<ReportEvidence> ReadyForIncident(Guid incidentId, EvidenceTarget target)
    {
        var query = db.ReportEvidence.AsNoTracking().Where(row => row.Ready &&
            db.Reports.Any(report => report.Id == row.ReportId && report.IncidentId == incidentId));
        return target is EvidenceTarget.Municipal municipal ? query.Where(row => row.ReportId == municipal.ReportId) : query;
    }

    public async Task<EvidenceUpload> UploadAsync(Guid citizenId, Guid reportId, EvidenceImage image,
        CancellationToken cancellationToken)
    {
        var hash = Convert.ToHexString(SHA256.HashData(image.Content));
        Guid evidenceId;
        // Commit the reservation before touching MinIO so recovery always has the object's key.
        await using (var reservation = await db.Database.BeginTransactionAsync(cancellationToken))
        {
            if (!await LockReportAsync(reportId, citizenId, cancellationToken))
                return new(EvidenceUploadOutcome.NotFound);

            var row = await db.ReportEvidence.SingleOrDefaultAsync(item =>
                item.ReportId == reportId && item.ContentHash == hash, cancellationToken);
            if (row is { Ready: true }) return new(EvidenceUploadOutcome.Existing, Metadata(row));
            if (row is null)
            {
                var count = await db.ReportEvidence.CountAsync(item => item.ReportId == reportId, cancellationToken);
                if (count >= limits.MaxPerReport) return new(EvidenceUploadOutcome.LimitReached);

                row = new ReportEvidence(Guid.NewGuid(), reportId, image.OriginalName, image.MimeType,
                    image.Content.Length, hash, clock.GetUtcNow());
                db.ReportEvidence.Add(row);
            }
            else
            {
                row.Touch(clock.GetUtcNow());
            }

            evidenceId = row.Id;
            await db.SaveChangesAsync(cancellationToken);
            await reservation.CommitAsync(cancellationToken);
        }

        db.ChangeTracker.Clear();
        await using var publication = await db.Database.BeginTransactionAsync(cancellationToken);
        if (!await LockReportAsync(reportId, citizenId, cancellationToken))
            return new(EvidenceUploadOutcome.NotFound);
        var pending = await db.ReportEvidence.SingleOrDefaultAsync(row => row.Id == evidenceId, cancellationToken);
        if (pending is null) return new(EvidenceUploadOutcome.Unavailable);
        if (pending.Ready) return new(EvidenceUploadOutcome.Existing, Metadata(pending));

        try { await objects.PutAsync(pending.ObjectKey, pending.MimeType, image.Content, cancellationToken); }
        catch (EvidenceStorageException) { return new(EvidenceUploadOutcome.Unavailable); }

        pending.Complete();
        await db.SaveChangesAsync(cancellationToken);
        await publication.CommitAsync(cancellationToken);
        return new(EvidenceUploadOutcome.Created, Metadata(pending));
    }

    public async Task CleanExpiredAsync(DateTimeOffset cutoff, CancellationToken cancellationToken)
    {
        var expired = await db.ReportEvidence.AsNoTracking().Where(row => !row.Ready && row.TouchedAt < cutoff)
            .OrderBy(row => row.TouchedAt).Take(20).Select(row => new { row.Id, row.ReportId }).ToListAsync(cancellationToken);
        foreach (var entry in expired)
        {
            db.ChangeTracker.Clear();
            await using var cleanup = await db.Database.BeginTransactionAsync(cancellationToken);
            await LockReportAsync(entry.ReportId, null, cancellationToken);
            var row = await db.ReportEvidence.SingleOrDefaultAsync(item =>
                item.Id == entry.Id && !item.Ready && item.TouchedAt < cutoff, cancellationToken);
            if (row is null) continue;
            // Retain the reservation if the object could not be removed. The next run can retry.
            try { await objects.DeleteAsync(row.ObjectKey, cancellationToken); }
            catch (EvidenceStorageException) { continue; }

            db.ReportEvidence.Remove(row);
            await db.SaveChangesAsync(cancellationToken);
            await cleanup.CommitAsync(cancellationToken);
        }
    }

    private async Task<bool> LockReportAsync(Guid reportId, Guid? citizenId, CancellationToken cancellationToken)
    {
        // All writers and the cleaner take the same parent row lock before inspecting evidence.
        var ids = citizenId is { } owner
            ? await db.Database.SqlQuery<Guid>($"""SELECT "Id" AS "Value" FROM reports WHERE "Id"={reportId} AND "CitizenId"={owner} FOR UPDATE""")
                .ToListAsync(cancellationToken)
            : await db.Database.SqlQuery<Guid>($"""SELECT "Id" AS "Value" FROM reports WHERE "Id"={reportId} FOR UPDATE""")
                .ToListAsync(cancellationToken);
        return ids.Count != 0;
    }

    private IQueryable<ReportEvidence> ReadyForOwner(Guid citizenId, Guid reportId) =>
        db.ReportEvidence.AsNoTracking().Where(row => row.ReportId == reportId && row.Ready &&
            db.Reports.Any(report => report.Id == row.ReportId && report.CitizenId == citizenId));

    private static EvidenceMetadata Metadata(ReportEvidence row) =>
        new(row.Id, row.ReportId, row.OriginalName, row.MimeType, row.Size, row.CreatedAt);
}
