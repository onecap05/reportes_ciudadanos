using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using UrbanGo.Incident.Application.Incidents;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;
using UrbanGo.Incident.Infrastructure;
using UrbanGo.Incident.Infrastructure.Persistence;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class PostgresFactAttribute : FactAttribute
{
    public const string ConnectionVariable = "INCIDENT_TEST_CONNECTION";

    public PostgresFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(ConnectionVariable)))
            Skip = $"Configura {ConnectionVariable} para verificar PostgreSQL.";
    }
}

public sealed class IncidentPersistenceTests
{
    private static readonly DateTimeOffset CreatedAt = IncidentDomainTests.CreatedAt;
    private static CancellationToken Ct => CancellationToken.None;

    [Fact]
    public void Rejects_a_connection_to_another_database()
    {
        Assert.Throws<InvalidOperationException>(() =>
            new ServiceCollection().AddIncidentPersistence("Host=localhost;Database=other_db"));
    }

    [PostgresFact]
    public async Task Initial_migration_has_been_applied_and_model_matches_snapshot()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var applied = await fixture.Db.Database.GetAppliedMigrationsAsync(Ct);
        Assert.Contains(applied, migration => migration.EndsWith("_InitialIncidentCore", StringComparison.Ordinal));
        Assert.Empty(await fixture.Db.Database.GetPendingMigrationsAsync(Ct));
        Assert.False(fixture.Db.Database.HasPendingModelChanges());
    }

    [Fact]
    public void Merged_migrations_match_the_model_without_connecting_to_Postgres()
    {
        using var db = new IncidentDbContext(new DbContextOptionsBuilder<IncidentDbContext>()
            .UseNpgsql("Host=unused;Database=incident_db").Options);
        Assert.False(db.Database.HasPendingModelChanges());
    }

    [PostgresFact]
    public async Task Saves_and_recovers_aggregate_reports_and_history_with_their_ids()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var incident = IncidentDomainTests.CreateIncident();
        var first = AddReport(incident);
        fixture.Repository.Add(incident);
        await fixture.Repository.SaveChangesAsync(Ct);
        fixture.Db.ChangeTracker.Clear();

        var persistedIncident = await fixture.Repository.FindAsync(incident.Id, Ct);
        Assert.NotNull(persistedIncident);
        var second = AddReport(persistedIncident);
        var actorId = Guid.NewGuid();
        var history = Enum.GetValues<IncidentStatus>().Select(status => new IncidentStatusHistory(
            Guid.NewGuid(), incident.Id, status == IncidentStatus.Pending ? IncidentStatus.InReview : IncidentStatus.Pending,
            status, status == IncidentStatus.Pending ? null : actorId, CreatedAt, "Observación")).ToArray();
        fixture.Db.StatusHistory.AddRange(history);
        await fixture.Repository.SaveChangesAsync(Ct);
        fixture.Db.ChangeTracker.Clear();

        var loaded = await fixture.Repository.FindAsync(incident.Id, Ct);
        Assert.NotNull(loaded);
        Assert.Equal(incident.Id, loaded.Id);
        Assert.Equal(incident.MunicipalityId, loaded.MunicipalityId);
        Assert.Equal(IncidentStatus.Pending, loaded.Status);
        Assert.Equal(incident.CategoryCode, loaded.CategoryCode);
        Assert.Equal(incident.Latitude, loaded.Latitude);
        Assert.Equal(incident.Longitude, loaded.Longitude);
        Assert.Equal(3L, loaded.Revision);
        Assert.Equal(TimeSpan.Zero, loaded.UpdatedAt.Offset);
        Assert.Equal(2, loaded.Reports.Count);
        foreach (var report in new[] { first, second })
        {
            var storedReport = Assert.Single(loaded.Reports, item => item.Id == report.Id);
            Assert.Equal(report.Folio, storedReport.Folio);
            Assert.Equal(report.CitizenId, storedReport.CitizenId);
            Assert.Equal(report.Title, storedReport.Title);
            Assert.Equal(report.Description, storedReport.Description);
            Assert.Equal(incident.Id, storedReport.IncidentId);
            Assert.Equal(TimeSpan.Zero, storedReport.CreatedAt.Offset);
        }

        var storedHistory = await fixture.Db.StatusHistory.Where(row => row.IncidentId == incident.Id).ToListAsync(Ct);
        Assert.Equal(Enum.GetValues<IncidentStatus>(), storedHistory.Select(row => row.NewStatus).Order().ToArray());
        foreach (var entry in history)
        {
            var row = Assert.Single(storedHistory, item => item.Id == entry.Id);
            Assert.Equal(entry.ActorId, row.ActorId);
            Assert.Equal(entry.PreviousStatus, row.PreviousStatus);
            Assert.Equal(entry.Observation, row.Observation);
            Assert.Equal(TimeSpan.Zero, row.OccurredAt.Offset);
        }
    }

    [PostgresFact]
    public async Task Rejects_duplicate_folios_across_incidents()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var first = IncidentDomainTests.CreateIncident();
        var second = IncidentDomainTests.CreateIncident();
        var folio = AddReport(first).Folio;
        AddReport(second, folio);

        fixture.Repository.Add(first);
        await fixture.Repository.SaveChangesAsync(Ct);
        fixture.Repository.Add(second);
        var error = await Assert.ThrowsAsync<DbUpdateException>(() => fixture.Repository.SaveChangesAsync(Ct));
        AssertPostgresError(error, PostgresErrorCodes.UniqueViolation, "IX_reports_Folio");
    }

    [PostgresFact]
    public async Task A_failed_report_insert_does_not_leave_its_incident()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var accepted = IncidentDomainTests.CreateIncident();
        var folio = AddReport(accepted).Folio;
        fixture.Repository.Add(accepted);
        await fixture.Repository.SaveChangesAsync(Ct);

        var rejected = IncidentDomainTests.CreateIncident();
        var rejectedReport = AddReport(rejected, folio);
        fixture.Repository.Add(rejected);
        await Assert.ThrowsAsync<DbUpdateException>(() => fixture.Repository.SaveChangesAsync(Ct));
        fixture.Db.ChangeTracker.Clear();

        Assert.Null(await fixture.Repository.FindAsync(rejected.Id, Ct));
        Assert.False(await fixture.Db.Reports.AnyAsync(report => report.Id == rejectedReport.Id, Ct));
        Assert.NotNull(await fixture.Repository.FindAsync(accepted.Id, Ct));
    }

    [PostgresFact]
    public async Task Rejects_reports_that_reference_a_missing_incident()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var report = AddReport(IncidentDomainTests.CreateIncident());
        fixture.Db.Reports.Add(report);
        var error = await Assert.ThrowsAsync<DbUpdateException>(() => fixture.Repository.SaveChangesAsync(Ct));
        AssertPostgresError(error, PostgresErrorCodes.ForeignKeyViolation, "FK_reports_incidents_IncidentId");
    }

    [PostgresFact]
    public async Task Rejects_history_that_references_a_missing_incident()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        fixture.Db.StatusHistory.Add(new IncidentStatusHistory(Guid.NewGuid(), Guid.NewGuid(),
            IncidentStatus.Pending, IncidentStatus.InReview, null, CreatedAt));
        var error = await Assert.ThrowsAsync<DbUpdateException>(() => fixture.Repository.SaveChangesAsync(Ct));
        AssertPostgresError(error, PostgresErrorCodes.ForeignKeyViolation, "FK_incident_status_history_incidents_IncidentId");
    }

    [PostgresFact]
    public async Task Rejects_unsanctioned_status_in_postgres()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var incident = IncidentDomainTests.CreateIncident();
        fixture.Repository.Add(incident);
        await fixture.Repository.SaveChangesAsync(Ct);
        var error = await Assert.ThrowsAsync<PostgresException>(() => fixture.Db.Database
            .ExecuteSqlInterpolatedAsync($"""UPDATE incidents SET "Status" = {"Unknown"} WHERE "Id" = {incident.Id}""", Ct));
        Assert.Equal(PostgresErrorCodes.CheckViolation, error.SqlState);
        Assert.Equal("CK_incidents_status", error.ConstraintName);
    }

    [PostgresFact]
    public async Task Rejects_a_stale_revision_when_linking_reports()
    {
        await using var fixture = await DatabaseFixture.CreateAsync();
        var incident = IncidentDomainTests.CreateIncident();
        fixture.Repository.Add(incident);
        await fixture.Repository.SaveChangesAsync(Ct);

        var options = new DbContextOptionsBuilder<IncidentDbContext>()
            .UseNpgsql(fixture.Db.Database.GetDbConnection()).Options;
        await using var staleDb = new IncidentDbContext(options);
        await staleDb.Database.UseTransactionAsync(fixture.Transaction.GetDbTransaction(), Ct);
        var stale = await staleDb.Incidents.SingleAsync(row => row.Id == incident.Id, Ct);
        AddReport(stale);
        AddReport(incident);
        await fixture.Repository.SaveChangesAsync(Ct);
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => staleDb.SaveChangesAsync(Ct));
    }

    private static Report AddReport(IncidentAggregate incident, string? folio = null) => incident.AddReport(
        Guid.NewGuid(), folio ?? $"TEST-{Guid.NewGuid():N}", Guid.NewGuid(), "Bache", "Descripción original", CreatedAt);

    private static void AssertPostgresError(DbUpdateException error, string sqlState, string constraint)
    {
        var databaseError = Assert.IsType<PostgresException>(error.InnerException);
        Assert.Equal(sqlState, databaseError.SqlState);
        Assert.Equal(constraint, databaseError.ConstraintName);
    }

    private sealed class DatabaseFixture(NpgsqlConnection admin, string schema,
        ServiceProvider services, AsyncServiceScope scope, IncidentDbContext db, IDbContextTransaction transaction)
        : IAsyncDisposable
    {
        public IncidentDbContext Db { get; } = db;
        public IDbContextTransaction Transaction { get; } = transaction;
        public IIncidentRepository Repository { get; } = scope.ServiceProvider.GetRequiredService<IIncidentRepository>();

        public static async Task<DatabaseFixture> CreateAsync()
        {
            var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)
                ?? throw new InvalidOperationException("Falta la conexión de prueba de Incident.");
            var admin = new NpgsqlConnection(connection);
            await admin.OpenAsync(Ct);
            var schema = $"incident_persistence_test_{Guid.NewGuid():N}";
            await using (var create = new NpgsqlCommand($"CREATE SCHEMA {schema}", admin))
                await create.ExecuteNonQueryAsync(Ct);
            var scopedConnection = new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema }.ConnectionString;
            var services = new ServiceCollection().AddIncidentPersistence(scopedConnection).BuildServiceProvider();
            var scope = services.CreateAsyncScope();
            try
            {
                var db = scope.ServiceProvider.GetRequiredService<IncidentDbContext>();
                await db.Database.MigrateAsync(Ct);
                var transaction = await db.Database.BeginTransactionAsync(Ct);
                return new DatabaseFixture(admin, schema, services, scope, db, transaction);
            }
            catch
            {
                await scope.DisposeAsync();
                await services.DisposeAsync();
                await using var drop = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", admin);
                await drop.ExecuteNonQueryAsync(Ct);
                await admin.DisposeAsync();
                throw;
            }
        }

        public async ValueTask DisposeAsync()
        {
            await Transaction.DisposeAsync();
            await scope.DisposeAsync();
            await services.DisposeAsync();
            await using (var drop = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", admin))
                await drop.ExecuteNonQueryAsync(Ct);
            await admin.DisposeAsync();
        }
    }
}
