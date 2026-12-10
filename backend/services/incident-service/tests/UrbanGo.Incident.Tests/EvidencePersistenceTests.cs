using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using UrbanGo.Incident.Api.Reports;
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
            byte[] bytes = [1, 2, 3];
            await using var source = new MemoryStream(bytes);
            var video = new EvidenceMedia("video.mp4", "video/mp4", EvidenceKind.Video, source, bytes.Length);
            await Assert.ThrowsAsync<DbUpdateException>(() => access.UploadAsync(report.CitizenId, report.Id, video, Ct));
            db.ChangeTracker.Clear();
            var pending = await db.ReportEvidence.SingleAsync(row => row.ReportId == report.Id, Ct);
            Assert.False(pending.Ready);
            Assert.Empty((await access.ListAsync(report.CitizenId, report.Id, Ct))!);
            Assert.Null(await access.DownloadAsync(report.CitizenId, report.Id, pending.Id, Ct));
            Assert.Equal(bytes, store.Objects[pending.ObjectKey]);

            var result = await access.UploadAsync(report.CitizenId, report.Id, video, Ct);
            Assert.Equal(EvidenceUploadOutcome.Created, result.Outcome);
            Assert.Equal(pending.Id, result.Metadata!.Id);
            Assert.Single(store.Objects);
            var download = await access.DownloadAsync(report.CitizenId, report.Id, pending.Id, Ct);
            using var range = await download!.OpenAsync(new(1, 2), Ct);
            Assert.Equal(2, range.Stream.ReadByte());
            Assert.Equal(3, range.Stream.ReadByte());
            Assert.Equal(-1, range.Stream.ReadByte());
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
            await using var source = new MemoryStream([1, 2, 3]);
            var video = new EvidenceMedia("video.webm", "video/webm", EvidenceKind.Video, source, 3);
            var result = await access.UploadAsync(report.CitizenId, report.Id, video, Ct);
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

    [PostgresFact]
    public async Task Concurrent_videos_respect_their_own_limit_without_using_photo_slots()
    {
        var store = new ObjectStorage();
        var limits = new EvidenceLimits(MaxPerReport: 1, MaxVideosPerReport: 2);
        await WithReportAsync(async (db, report) =>
        {
            var connection = db.Database.GetConnectionString()!;
            var options = new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(connection).Options;
            var uploads = await Task.WhenAll(Enumerable.Range(1, 3).Select(async index =>
            {
                await using var scope = new IncidentDbContext(options);
                await using var content = new MemoryStream([(byte)index]);
                var access = new ReportEvidenceAccess(scope, store, limits, TimeProvider.System);
                return await access.UploadAsync(report.CitizenId, report.Id,
                    new("upload.webm", "video/webm", EvidenceKind.Video, content, 1), Ct);
            }));
            Assert.Equal(2, uploads.Count(result => result.Outcome == EvidenceUploadOutcome.Created));
            Assert.Single(uploads, result => result.Outcome == EvidenceUploadOutcome.LimitReached);

            var photoAccess = new ReportEvidenceAccess(db, store, limits, TimeProvider.System);
            await using var photo = new MemoryStream([42]);
            var image = new EvidenceMedia("photo.png", "image/png", EvidenceKind.Image, photo, 1);
            Assert.Equal(EvidenceUploadOutcome.Created, (await photoAccess.UploadAsync(report.CitizenId, report.Id, image, Ct)).Outcome);
        }, failPublication: false);
    }

    [PostgresFact]
    public async Task Public_media_require_individual_owner_consent_and_can_be_revoked()
    {
        var store = new ObjectStorage();
        await WithReportAsync(async (db, report) =>
        {
            var access = new ReportEvidenceAccess(db, store, new(), TimeProvider.System);
            await using var photo = new MemoryStream([0xff, 0xd8, 0xff]);
            var image = await access.UploadAsync(report.CitizenId, report.Id,
                new("private.jpg", "image/jpeg", EvidenceKind.Image, photo, 3), Ct);
            await using var video = new MemoryStream([0, 1, 2, 3]);
            var clip = await access.UploadAsync(report.CitizenId, report.Id,
                new("private.mp4", "video/mp4", EvidenceKind.Video, video, 4), Ct);
            await using var webm = new MemoryStream([4, 5, 6, 7]);
            var otherClip = await access.UploadAsync(report.CitizenId, report.Id,
                new("private.webm", "video/webm", EvidenceKind.Video, webm, 4), Ct);
            var imageId = image.Metadata!.Id;
            var clipId = clip.Metadata!.Id;

            Assert.Equal(EvidencePublicationOutcome.NotFound,
                await access.SetPubliclyVisibleAsync(Guid.NewGuid(), report.Id, imageId, true, Ct));
            Assert.Equal(EvidencePublicationOutcome.NotFound,
                await access.SetPubliclyVisibleAsync(Guid.NewGuid(), report.Id, clipId, true, Ct));
            Assert.Empty(await access.ListPublicAsync(report.IncidentId, Ct));
            Assert.Null(await access.DownloadPublicAsync(report.IncidentId, clipId, Ct));
            await AssertPublicNotFound(clipId);
            Assert.Equal(EvidencePublicationOutcome.Updated,
                await access.SetPubliclyVisibleAsync(report.CitizenId, report.Id, clipId, true, Ct));
            Assert.Equal(new PublicEvidenceMetadata(clipId, "video/mp4"), Assert.Single(await access.ListPublicAsync(report.IncidentId, Ct)));

            Assert.Equal(EvidencePublicationOutcome.Updated,
                await access.SetPubliclyVisibleAsync(report.CitizenId, report.Id, imageId, true, Ct));
            db.ChangeTracker.Clear();
            var mixed = await access.ListPublicAsync(report.IncidentId, Ct);
            Assert.Equal(new[] { imageId, clipId }.Order(), mixed.Select(item => item.Id).Order());
            Assert.Null(await access.DownloadPublicAsync(report.IncidentId, otherClip.Metadata!.Id, Ct));

            Assert.Equal(EvidencePublicationOutcome.Updated,
                await access.SetPubliclyVisibleAsync(report.CitizenId, report.Id, otherClip.Metadata.Id, true, Ct));
            Assert.Equal("video/webm", (await access.DownloadPublicAsync(report.IncidentId, otherClip.Metadata.Id, Ct))!.Metadata.MimeType);
            foreach (var (item, mime, bytes) in new[]
            {
                (clipId, "video/mp4", new byte[] { 1, 2 }),
                (otherClip.Metadata.Id, "video/webm", new byte[] { 5, 6 })
            })
            {
                var http = new DefaultHttpContext();
                http.Request.Method = "GET";
                http.Request.Headers.Range = "bytes=1-2";
                using var body = new MemoryStream();
                http.Response.Body = body;
                await PublicIncidentEndpoints.PublicMediaAsync(report.IncidentId, item, http, access,
                    new(new()), new(), NullLogger<Program>.Instance, Ct);
                Assert.Equal(206, http.Response.StatusCode);
                Assert.Equal(mime, http.Response.ContentType);
                Assert.Equal("bytes 1-2/4", http.Response.Headers.ContentRange.ToString());
                Assert.Equal("no-store", http.Response.Headers.CacheControl.ToString());
                Assert.DoesNotContain("private", http.Response.Headers.ContentDisposition.ToString());
                Assert.Equal(bytes, body.ToArray());
            }

            var publicDownload = await access.DownloadPublicAsync(report.IncidentId, imageId, Ct);
            Assert.NotNull(publicDownload);
            using var content = await publicDownload!.OpenAsync(null, Ct);
            using var copy = new MemoryStream();
            await content.Stream.CopyToAsync(copy, Ct);
            Assert.Equal([0xff, 0xd8, 0xff], copy.ToArray());

            Assert.Equal(EvidencePublicationOutcome.Updated,
                await access.SetPubliclyVisibleAsync(report.CitizenId, report.Id, imageId, false, Ct));
            Assert.Equal(EvidencePublicationOutcome.Updated,
                await access.SetPubliclyVisibleAsync(report.CitizenId, report.Id, clipId, false, Ct));
            Assert.Null(await access.DownloadPublicAsync(report.IncidentId, clipId, Ct));
            await AssertPublicNotFound(clipId);
            Assert.NotNull(await access.DownloadAsync(report.CitizenId, report.Id, clipId, Ct));
            Assert.NotNull(await access.DownloadAsync(report.CitizenId, report.Id, imageId, Ct));

            var incident = await db.Incidents.SingleAsync(row => row.Id == report.IncidentId, Ct);
            incident.Review(report.CitizenId, incident.UpdatedAt.AddSeconds(1), null);
            incident.Reject(report.CitizenId, incident.UpdatedAt.AddSeconds(1), "Prueba");
            await db.SaveChangesAsync(Ct);
            Assert.Empty(await access.ListPublicAsync(report.IncidentId, Ct));
            Assert.Null(await access.DownloadPublicAsync(report.IncidentId, otherClip.Metadata.Id, Ct));
            await AssertPublicNotFound(otherClip.Metadata.Id);

            async Task AssertPublicNotFound(Guid evidenceId)
            {
                var result = await PublicIncidentEndpoints.PublicMediaAsync(report.IncidentId, evidenceId,
                    new DefaultHttpContext(), access, new(new()), new(), NullLogger<Program>.Instance, Ct);
                Assert.Equal(404, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
            }
        }, failPublication: false);
    }

    [PostgresFact]
    public async Task A_cancelled_incident_cannot_expose_an_authorized_video()
    {
        await WithReportAsync(async (db, report) =>
        {
            var access = new ReportEvidenceAccess(db, new ObjectStorage(), new(), TimeProvider.System);
            using var content = new MemoryStream([1, 2, 3]);
            var uploaded = await access.UploadAsync(report.CitizenId, report.Id,
                new("clip.webm", "video/webm", EvidenceKind.Video, content, 3), Ct);
            var evidenceId = uploaded.Metadata!.Id;
            await access.SetPubliclyVisibleAsync(report.CitizenId, report.Id, evidenceId, true, Ct);
            Assert.NotNull(await access.DownloadPublicAsync(report.IncidentId, evidenceId, Ct));
            var incident = await db.Incidents.SingleAsync(row => row.Id == report.IncidentId, Ct);
            incident.Cancel(null, report.CitizenId, incident.UpdatedAt.AddSeconds(1), "Prueba");
            await db.SaveChangesAsync(Ct);
            Assert.Empty(await access.ListPublicAsync(report.IncidentId, Ct));
            Assert.Null(await access.DownloadPublicAsync(report.IncidentId, evidenceId, Ct));
        }, failPublication: false);
    }

    private static async Task WithReportAsync(Func<IncidentDbContext, Report, Task> test, bool failPublication = true)
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        var schema = $"incident_evidence_test_{Guid.NewGuid():N}";
        await using var admin = new NpgsqlConnection(connection);
        await admin.OpenAsync(Ct);
        await using (var create = new NpgsqlCommand($"CREATE SCHEMA {schema}", admin))
            await create.ExecuteNonQueryAsync(Ct);
        try
        {
            var scoped = new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema }.ConnectionString;
            var options = new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(scoped);
            if (failPublication) options.AddInterceptors(new FailPublicationOnce());
            await using var db = new IncidentDbContext(options.Options);
            await db.Database.MigrateAsync(Ct);
            var incident = IncidentDomainTests.CreateIncident();
            var report = incident.AddReport(Guid.NewGuid(), $"TEST-{Guid.NewGuid():N}", Guid.NewGuid(),
                "Bache", "Evidencia de prueba", IncidentDomainTests.CreatedAt);
            db.Incidents.Add(incident);
            await db.SaveChangesAsync(Ct);
            await test(db, report);
        }
        finally
        {
            await using var drop = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", admin);
            await drop.ExecuteNonQueryAsync(Ct);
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

        public async Task PutAsync(string key, string mimeType, Stream content, int size, CancellationToken cancellationToken)
        {
            var data = new byte[size];
            await content.ReadExactlyAsync(data, cancellationToken);
            Objects[key] = data;
            if (FailUpload) throw new EvidenceStorageException();
        }

        public Task<EvidenceContent> OpenAsync(string key, int size, EvidenceRange? range, CancellationToken cancellationToken)
        {
            var data = Objects[key];
            var stream = range is { } part
                ? new MemoryStream(data, (int)part.Start, (int)part.Length, writable: false)
                : new MemoryStream(data, writable: false);
            return Task.FromResult(new EvidenceContent(stream, stream));
        }

        public Task DeleteAsync(string key, CancellationToken cancellationToken)
        {
            if (FailDelete || !Objects.ContainsKey(key)) throw new EvidenceStorageException();
            Objects.Remove(key);
            return Task.CompletedTask;
        }
    }
}
