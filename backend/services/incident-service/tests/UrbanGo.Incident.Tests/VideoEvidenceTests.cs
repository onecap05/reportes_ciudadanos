using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using UrbanGo.Incident.Api.Reports;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Persistence;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class VideoEvidenceTests
{
    [Theory]
    [InlineData("bytes=2-5", 2, 5)]
    [InlineData("bytes=7-", 7, 9)]
    [InlineData("bytes=8-59", 8, 9)]
    [InlineData("bytes=-4", 6, 9)]
    [InlineData("bytes=-80", 0, 9)]
    public void Parses_single_bounded_ranges(string header, long start, long end) =>
        Assert.Equal(new EvidenceRange(start, end), EvidenceEndpoints.ParseRange(header, 10));

    [Theory]
    [InlineData("bytes=10-")]
    [InlineData("bytes=2-1")]
    [InlineData("bytes=-0")]
    [InlineData("bytes=0-1,3-4")]
    [InlineData("frames=0-2")]
    public void Rejects_unsatisfiable_or_unsupported_ranges(string header) =>
        Assert.Null(EvidenceEndpoints.ParseRange(header, 10));

    [Fact]
    public async Task Unsatisfiable_ranges_never_open_the_object()
    {
        var context = new DefaultHttpContext();
        context.Request.Method = "GET";
        context.Request.Headers.Range = "bytes=16-";
        var metadata = new EvidenceMetadata(Guid.NewGuid(), Guid.NewGuid(), "upload.mov", "video/mp4", 16,
            DateTimeOffset.UtcNow, "video");
        var result = await EvidenceEndpoints.DownloadResultAsync(context, () => Task.FromResult<EvidenceDownload?>(
            new(metadata, (_, _) => throw new InvalidOperationException("No debe abrir MinIO."))));

        Assert.Equal(416, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        Assert.Equal("bytes */16", context.Response.Headers.ContentRange.ToString());
    }

    [Fact]
    public void Distinguishes_webm_document_type_from_other_ebml_files()
    {
        byte[] webm = [0x1a, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84, .. "webm"u8];
        byte[] matroska = [0x1a, 0x45, 0xdf, 0xa3, 0x8b, 0x42, 0x82, 0x88, .. "matroska"u8];
        Assert.Equal(VideoContainer.WebM, VideoHeader.Read(webm));
        Assert.Null(VideoHeader.Read(matroska));
        Assert.Null(VideoHeader.Read(webm.AsSpan(0, 8)));
    }

    [PostgresFact]
    public async Task Migration_preserves_the_key_size_and_ready_state_of_old_photographs()
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        var schema = $"incident_media_test_{Guid.NewGuid():N}";
        await using var admin = new NpgsqlConnection(connection);
        await admin.OpenAsync();
        await using var create = new NpgsqlCommand($"CREATE SCHEMA {schema}", admin);
        await create.ExecuteNonQueryAsync();
        try
        {
            var scoped = new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema }.ConnectionString;
            var options = new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(scoped).Options;
            await using var db = new IncidentDbContext(options);
            await db.GetService<IMigrator>().MigrateAsync("20261204035158_IncidentOutboxAndCommunityInbox");
            var incident = IncidentDomainTests.CreateIncident();
            var report = incident.AddReport(Guid.NewGuid(), "TEST-FOTO", Guid.NewGuid(), "Foto", "Foto anterior",
                IncidentDomainTests.CreatedAt);
            var id = Guid.NewGuid();
            var key = $"reports/{report.Id:N}/{id:N}";
            var date = IncidentDomainTests.CreatedAt.ToUniversalTime();
            const string hash = "0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF";
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO incidents ("Id", "MunicipalityId", "CategoryCode", "Latitude", "Longitude", "Status",
                    "CreatedAt", "UpdatedAt", "Revision")
                VALUES ({incident.Id}, {incident.MunicipalityId}, {incident.CategoryCode}, {incident.Latitude},
                    {incident.Longitude}, 'Pending', {date}, {date}, 1);
                INSERT INTO reports ("Id", "Folio", "CitizenId", "IncidentId", "Title", "Description", "CreatedAt")
                VALUES ({report.Id}, {report.Folio}, {report.CitizenId}, {incident.Id}, {report.Title}, {report.Description}, {date});
                INSERT INTO report_evidence ("Id", "ReportId", "ObjectKey", "OriginalName", "MimeType",
                    "Size", "ContentHash", "CreatedAt", "TouchedAt", "Ready")
                VALUES ({id}, {report.Id}, {key}, 'original.png', 'image/png', 120, {hash}, {date}, {date}, TRUE)
                """);
            const string previous = "20261209090000_CrewOrdersAndResolutionPhotos";
            await db.GetService<IMigrator>().MigrateAsync(previous);
            var oldVideo = new ReportEvidence(Guid.NewGuid(), report.Id, "original.webm", "video/webm", 300,
                new string('A', 64), date);
            oldVideo.Complete(300);
            db.ReportEvidence.Add(oldVideo);
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();

            await db.Database.MigrateAsync();
            var saved = await db.ReportEvidence.SingleAsync(row => row.Id == id);
            Assert.Equal(EvidenceKind.Image, saved.Kind);
            Assert.True(saved.Ready);
            Assert.False(saved.PubliclyVisible);
            Assert.Equal(key, saved.ObjectKey);
            Assert.Equal(120, saved.Size);
            Assert.Equal(hash, saved.ContentHash);
            var video = await db.ReportEvidence.SingleAsync(row => row.Id == oldVideo.Id);
            Assert.False(video.PubliclyVisible);
            Assert.Equal(oldVideo.ObjectKey, video.ObjectKey);
            video.SetPubliclyVisible(true);
            await db.SaveChangesAsync();

            await db.GetService<IMigrator>().MigrateAsync(previous);
            db.ChangeTracker.Clear();
            var rolledBack = await db.ReportEvidence.SingleAsync(row => row.Id == oldVideo.Id);
            Assert.False(rolledBack.PubliclyVisible);
            Assert.True(rolledBack.Ready);
            Assert.Equal(oldVideo.ObjectKey, rolledBack.ObjectKey);
        }
        finally
        {
            await using var drop = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", admin);
            await drop.ExecuteNonQueryAsync();
        }
    }
}
