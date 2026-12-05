using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Evidence;
using UrbanGo.Incident.Infrastructure.Persistence;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class EvidencePersistenceTests
{
    private static CancellationToken Ct => CancellationToken.None;

    [PostgresFact]
    public async Task Retains_the_reservation_when_postgres_fails_after_upload_and_retries_the_same_object()
    {
        var store = new ObjectStorage();
        await WithReportAsync(async (db, report) =>
        {
            var access = new ReportEvidenceAccess(db, store, new(), TimeProvider.System);
            var image = new EvidenceImage("photo.png", "image/png", [1, 2, 3]);
            await Assert.ThrowsAsync<DbUpdateException>(() => access.UploadAsync(report.CitizenId, report.Id, image, Ct));
            db.ChangeTracker.Clear();
            var pending = await db.ReportEvidence.SingleAsync(row => row.ReportId == report.Id, Ct);
            Assert.False(pending.Ready);
            Assert.Empty((await access.ListAsync(report.CitizenId, report.Id, Ct))!);
            Assert.Null(await access.DownloadAsync(report.CitizenId, report.Id, pending.Id, Ct));
            Assert.Equal(image.Content, store.Objects[pending.ObjectKey]);

            var result = await access.UploadAsync(report.CitizenId, report.Id, image, Ct);
            Assert.Equal(EvidenceUploadOutcome.Created, result.Outcome);
            Assert.Equal(pending.Id, result.Metadata!.Id);
            Assert.Single(store.Objects);
            Assert.Equal(image.Content, (await access.DownloadAsync(report.CitizenId, report.Id, pending.Id, Ct))!.Content);
        });
    }

    [PostgresFact]
    public async Task Retains_a_failed_upload_until_cleanup_can_delete_its_object()
    {
        var store = new ObjectStorage { FailUpload = true, FailDelete = true };
        await WithReportAsync(async (db, report) =>
        {
            // Only this test writes evidence with a timestamp before this cutoff.
            var clock = new FixedClock(new DateTimeOffset(1970, 1, 2, 0, 0, 0, TimeSpan.Zero));
            var access = new ReportEvidenceAccess(db, store, new(), clock);
            var image = new EvidenceImage("photo.png", "image/png", [1, 2, 3]);
            var result = await access.UploadAsync(report.CitizenId, report.Id, image, Ct);
            Assert.Equal(EvidenceUploadOutcome.Unavailable, result.Outcome);
            var pending = await db.ReportEvidence.AsNoTracking().SingleAsync(row => row.ReportId == report.Id, Ct);
            Assert.False(pending.Ready);
            Assert.Empty((await access.ListAsync(report.CitizenId, report.Id, Ct))!);

            var cutoff = clock.GetUtcNow().AddHours(2);
            await access.CleanExpiredAsync(cutoff, Ct);
            Assert.True(await db.ReportEvidence.AnyAsync(row => row.Id == pending.Id, Ct));
            store.FailDelete = false;
            await access.CleanExpiredAsync(cutoff, Ct);
            Assert.Empty(store.Objects);
            Assert.False(await db.ReportEvidence.AnyAsync(row => row.Id == pending.Id, Ct));
        }, failPublication: false);
    }

    private static async Task WithReportAsync(Func<IncidentDbContext, Report, Task> test, bool failPublication = true)
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        var options = new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(connection);
        if (failPublication) options.AddInterceptors(new FailPublicationOnce());
        await using var db = new IncidentDbContext(options.Options);
        var incident = IncidentDomainTests.CreateIncident();
        var report = incident.AddReport(Guid.NewGuid(), $"TEST-{Guid.NewGuid():N}", Guid.NewGuid(),
            "Bache", "Evidencia de prueba", IncidentDomainTests.CreatedAt);
        db.Incidents.Add(incident);
        await db.SaveChangesAsync(Ct);
        try { await test(db, report); }
        finally
        {
            await db.ReportEvidence.Where(row => row.ReportId == report.Id).ExecuteDeleteAsync(Ct);
            await db.Reports.Where(row => row.Id == report.Id).ExecuteDeleteAsync(Ct);
            await db.Incidents.Where(row => row.Id == incident.Id).ExecuteDeleteAsync(Ct);
        }
    }

    private sealed class FailPublicationOnce : SaveChangesInterceptor
    {
        private bool failed;
        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (!failed && eventData.Context!.ChangeTracker.Entries<ReportEvidence>().Any(row => row.Entity.Ready))
            {
                failed = true;
                throw new DbUpdateException("Test failure while publishing evidence metadata.");
            }
            return ValueTask.FromResult(result);
        }
    }

    private sealed class FixedClock(DateTimeOffset time) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => time;
    }

    private sealed class ObjectStorage : IEvidenceObjectStore
    {
        public Dictionary<string, byte[]> Objects { get; } = [];
        public bool FailUpload { get; init; }
        public bool FailDelete { get; set; }

        public Task PutAsync(string key, string mimeType, byte[] content, CancellationToken cancellationToken)
        {
            Objects[key] = content;
            if (FailUpload) throw new EvidenceStorageException();
            return Task.CompletedTask;
        }

        public Task<byte[]> GetAsync(string key, int size, CancellationToken cancellationToken) => Task.FromResult(Objects[key]);

        public Task DeleteAsync(string key, CancellationToken cancellationToken)
        {
            if (FailDelete || !Objects.ContainsKey(key)) throw new EvidenceStorageException();
            Objects.Remove(key);
            return Task.CompletedTask;
        }
    }
}
