using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using RabbitMQ.Client;
using UrbanGo.Incident.Application.Messaging;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Messaging;
using UrbanGo.Incident.Infrastructure.Persistence;
using UrbanGo.Shared.Contracts.Events;
using Xunit;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Tests;

public sealed class MessagingTests
{
    private static readonly DateTimeOffset Created = new(2025, 1, 1, 12, 0, 0, TimeSpan.Zero);
    private static CancellationToken Ct => CancellationToken.None;

    [PostgresFact]
    public async Task Business_changes_and_outbox_commit_or_roll_back_together()
    {
        await using var fixture = await TestSchema.CreateAsync();
        await using var db = fixture.Open();
        var accepted = await RegisterAsync(db, Created, "test-folio");
        var rejected = NewIncident(Created);
        AddReportAndEvents(db, rejected, "test-folio");
        await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Ct));

        await using var read = fixture.Open();
        Assert.False(await read.Incidents.AnyAsync(row => row.Id == rejected.Id, Ct));
        Assert.False(await read.Reports.AnyAsync(row => row.IncidentId == rejected.Id, Ct));
        var entries = await read.Outbox.OrderBy(row => row.Position).ToListAsync(Ct);
        Assert.All(entries, row => Assert.Equal(accepted.Id, row.IncidentId));
        Assert.Equal([nameof(IncidentCreatedV1), nameof(IncidentCommunitySnapshotV1), nameof(IncidentNotificationRequestedV1)],
            entries.Select(row => row.Type));
    }

    [PostgresFact]
    public async Task Outbox_retries_with_the_same_id_and_keeps_concurrent_dispatchers_in_order()
    {
        await using var fixture = await TestSchema.CreateAsync();
        await using var db = fixture.Open();
        var first = await RegisterAsync(db, Created, "first");
        var second = await RegisterAsync(db, Created.AddMilliseconds(1), "second");
        var clock = new ManualClock { Value = Created.AddHours(1) };
        var acquired = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var fail = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Guid attempted = Guid.Empty;
        var blocked = Dispatch(fixture, clock, async message =>
        {
            Assert.Equal(first.Id, message.IncidentId);
            Assert.Equal(0, message.Position);
            attempted = message.EventId;
            acquired.SetResult();
            await fail.Task.WaitAsync(TimeSpan.FromSeconds(15));
            throw new IOException();
        });

        try
        {
            await acquired.Task.WaitAsync(TimeSpan.FromSeconds(15));
            Assert.True(await Dispatch(fixture, clock, message =>
            {
                Assert.Equal(second.Id, message.IncidentId);
                Assert.Equal(0, message.Position);
                return Task.CompletedTask;
            }));
        }
        finally { fail.TrySetResult(); }
        Assert.True(await blocked);

        await using var read = fixture.Open();
        var pending = await read.Outbox.AsNoTracking().SingleAsync(row => row.EventId == attempted, Ct);
        Assert.Equal(1, pending.Attempts);
        Assert.Null(pending.PublishedAt);
        Assert.Equal(nameof(IOException), pending.LastError);

        var confirmed = new List<OutboxEvent>();
        Task Confirm(OutboxEvent message)
        {
            confirmed.Add(message);
            return Task.CompletedTask;
        }
        while (await Dispatch(fixture, clock, Confirm)) { }
        Assert.All(confirmed, row => Assert.Equal(second.Id, row.IncidentId));
        clock.Value = pending.NextAttemptAt;
        confirmed.Clear();
        while (await Dispatch(fixture, clock, Confirm)) { }
        Assert.Equal([0, 1, 2], confirmed.Select(row => row.Position));
        Assert.Equal(attempted, confirmed[0].EventId);
        var saved = await read.Outbox.AsNoTracking().SingleAsync(row => row.EventId == attempted, Ct);
        Assert.NotNull(saved.PublishedAt);
        Assert.Equal(2, saved.Attempts);
    }

    [PostgresFact]
    public async Task Inbox_deduplicates_and_persists_only_strictly_newer_priority_for_the_correct_municipality()
    {
        await using var fixture = await TestSchema.CreateAsync();
        await using var db = fixture.Open();
        var incident = await RegisterAsync(db, Created, "inbox-target");
        var inbox = new CommunityPriorityInbox(db, TimeProvider.System);
        var incoming = new IncidentCommunityPriorityChangedV1(Guid.NewGuid(), Created, incident.Id, incident.MunicipalityId, 3, 4, "medium");
        Task<PriorityReceipt> Deliver(IncidentCommunityPriorityChangedV1 message) =>
            inbox.ReceiveAsync(JsonSerializer.SerializeToUtf8Bytes(message), Ct);
        Assert.Equal(PriorityReceipt.Applied, await Deliver(incoming));
        Assert.Equal(PriorityReceipt.Ignored, await Deliver(incoming with { Revision = 99 }));
        Assert.Equal(PriorityReceipt.Ignored, await Deliver(incoming with { EventId = Guid.NewGuid(), Revision = 2 }));
        Assert.Equal(PriorityReceipt.Invalid, await Deliver(incoming with
            { EventId = Guid.NewGuid(), MunicipalityId = Guid.NewGuid(), Revision = 4 }));
        Assert.Equal(PriorityReceipt.Invalid, await Deliver(incoming with { EventId = Guid.NewGuid(), Level = "high" }));

        await using var reopened = fixture.Open();
        var priority = await reopened.Set<IncidentCommunityPriority>().SingleAsync(Ct);
        Assert.Equal(3, priority.Revision);
        Assert.Equal(4, priority.Score);
        Assert.Equal(2, await reopened.Set<CommunityInboxEntry>().CountAsync(Ct));
        Assert.Equal(IncidentStatus.Pending, (await reopened.Incidents.SingleAsync(Ct)).Status);
    }

    [BrokerFact]
    public async Task Recovers_after_a_real_connection_failure_and_requires_a_routable_broker_confirmation()
    {
        await using var fixture = await TestSchema.CreateAsync();
        await using var seed = fixture.Open();
        await RegisterAsync(seed, Created, "broker-target");
        var first = await seed.Outbox.SingleAsync(row => row.Position == 0, Ct);
        var route = $"urbango.incident.test.{Guid.NewGuid():N}";
        var options = new IncidentRabbitOptions(Environment.GetEnvironmentVariable("INCIDENT_TEST_RABBIT_HOST")!, 5672,
            Environment.GetEnvironmentVariable("INCIDENT_TEST_RABBIT_USER")!,
            Environment.GetEnvironmentVariable("INCIDENT_TEST_RABBIT_PASSWORD")!, route, route);
        var clock = new ManualClock { Value = Created.AddHours(1) };

        async Task<OutboxEvent> Run(IncidentRabbitOptions broker)
        {
            await using var publisher = new RabbitOutboxPublisher(broker);
            await using var db = fixture.Open();
            Assert.True(await new OutboxDispatch(db, publisher, clock, NullLogger<OutboxDispatch>.Instance).RunOnceAsync(Ct));
            return await db.Outbox.AsNoTracking().SingleAsync(row => row.EventId == first.EventId, Ct);
        }

        var disconnected = await Run(options with { Port = 1 });
        Assert.Null(disconnected.PublishedAt);
        Assert.Equal(1, disconnected.Attempts);
        clock.Value = disconnected.NextAttemptAt;

        await using var connection = await options.ConnectAsync("incident-outbox-test", Ct);
        await using var channel = await connection.CreateChannelAsync(cancellationToken: Ct);
        await channel.ExchangeDeclareAsync(route, ExchangeType.Direct, durable: true, cancellationToken: Ct);
        await channel.QueueDeclareAsync(route, durable: true, exclusive: false, autoDelete: false, cancellationToken: Ct);
        try
        {
            var returned = await Run(options);
            Assert.Null(returned.PublishedAt);
            Assert.Equal(2, returned.Attempts);
            clock.Value = returned.NextAttemptAt;

            await channel.QueueBindAsync(route, route, "incident.created.v1", cancellationToken: Ct);
            var confirmed = await Run(options);
            Assert.NotNull(confirmed.PublishedAt);
            Assert.Equal(3, confirmed.Attempts);
            var delivered = await channel.BasicGetAsync(route, autoAck: false, Ct);
            Assert.NotNull(delivered);
            Assert.True(delivered.BasicProperties.Persistent);
            Assert.Equal("application/json", delivered.BasicProperties.ContentType);
            Assert.Equal(first.EventId.ToString("D"), delivered.BasicProperties.MessageId);
            await channel.BasicAckAsync(delivered.DeliveryTag, multiple: false, Ct);
        }
        finally
        {
            await channel.QueueDeleteAsync(route, cancellationToken: Ct);
            await channel.ExchangeDeleteAsync(route, cancellationToken: Ct);
        }
    }

    [Fact]
    public void Linking_only_updates_the_snapshot_and_assignment_does_not_duplicate_a_recipient()
    {
        var target = NewIncident(Created);
        var creator = Guid.NewGuid();
        var worker = Guid.NewGuid();
        var admin = Guid.NewGuid();
        var outbox = new RecordedEvents();
        var events = new IncidentEvents(outbox);
        target.AddReport(Guid.NewGuid(), "1", creator, "Bache", "Prueba", Created);
        target.AddReport(Guid.NewGuid(), "2", worker, "Bache", "Prueba", Created);
        events.ReportAdded(target, created: false);
        var linked = Assert.Single(outbox.Entries);
        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var snapshot = JsonSerializer.Deserialize<IncidentCommunitySnapshotV1>(linked.Payload, json)!;
        Assert.Equal(new[] { creator, worker }.Order(), snapshot.AuthorIds);
        Assert.True(snapshot.IsOpenForConfirmation);
        Assert.Equal(target.Revision, snapshot.Revision);

        outbox.Entries.Clear();
        var review = target.Review(admin, Created, null);
        var order = new WorkOrder(Guid.NewGuid(), target, worker, admin, Created, null);
        var assignment = target.Assign(order, null);
        Assert.True(assignment.OccurredAt > review.OccurredAt);
        events.StatusChanged(target, assignment, [creator, creator, worker], order);
        Assert.Equal(3, outbox.Entries.Count);
        var notices = outbox.Entries.Skip(1).Select(row => JsonSerializer.Deserialize<IncidentNotificationRequestedV1>(row.Payload, json)!).ToList();
        Assert.Contains(notices, row => row.UserId == creator && row.Kind == "status-changed");
        Assert.Contains(notices, row => row.UserId == worker && row.Kind == "work-assigned");
    }

    private static async Task<bool> Dispatch(TestSchema fixture, TimeProvider clock, Func<OutboxEvent, Task> send)
    {
        await using var db = fixture.Open();
        return await new OutboxDispatch(db, new Publisher(send), clock, NullLogger<OutboxDispatch>.Instance).RunOnceAsync(Ct);
    }

    private static IncidentAggregate NewIncident(DateTimeOffset at) =>
        new(Guid.NewGuid(), Guid.NewGuid(), IncidentCategory.Pothole, 19.53, -96.92, at);

    private static async Task<IncidentAggregate> RegisterAsync(IncidentDbContext db, DateTimeOffset at, string folio)
    {
        var incident = NewIncident(at);
        AddReportAndEvents(db, incident, folio);
        await db.SaveChangesAsync(Ct);
        return incident;
    }

    private static void AddReportAndEvents(IncidentDbContext db, IncidentAggregate incident, string folio)
    {
        incident.AddReport(Guid.NewGuid(), folio, Guid.NewGuid(), "Bache", "Prueba", incident.CreatedAt);
        db.Incidents.Add(incident);
        new IncidentEvents(new IncidentOutbox(db)).ReportAdded(incident, created: true);
    }

    private sealed class Publisher(Func<OutboxEvent, Task> publish) : IOutboxPublisher
    {
        public Task PublishAsync(OutboxEvent message, CancellationToken ct) => publish(message);
    }

    private sealed class RecordedEvents : IIncidentOutbox
    {
        public List<OutgoingIncidentEvent> Entries { get; } = [];
        public void Add(OutgoingIncidentEvent message) => Entries.Add(message);
    }

    private sealed class ManualClock : TimeProvider
    {
        public DateTimeOffset Value { get; set; }
        public override DateTimeOffset GetUtcNow() => Value;
    }

    private sealed class BrokerFactAttribute : FactAttribute
    {
        public BrokerFactAttribute()
        {
            if (new[] { PostgresFactAttribute.ConnectionVariable, "INCIDENT_TEST_RABBIT_HOST", "INCIDENT_TEST_RABBIT_USER",
                    "INCIDENT_TEST_RABBIT_PASSWORD" }.Any(name => string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(name))))
                Skip = "La prueba requiere PostgreSQL y acceso a RabbitMQ de Compose.";
        }
    }

    private sealed class TestSchema(string connection, string schema) : IAsyncDisposable
    {
        public IncidentDbContext Open() => new(new DbContextOptionsBuilder<IncidentDbContext>()
            .UseNpgsql(new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema }.ConnectionString).Options);

        public static async Task<TestSchema> CreateAsync()
        {
            var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
            var schema = $"incident_test_{Guid.NewGuid():N}";
            var fixture = new TestSchema(connection, schema);
            await fixture.ExecuteAsync($"CREATE SCHEMA {schema}");
            try
            {
                await using var db = fixture.Open();
                await db.Database.MigrateAsync(Ct);
                return fixture;
            }
            catch
            {
                await fixture.DisposeAsync();
                throw;
            }
        }

        public async ValueTask DisposeAsync() => await ExecuteAsync($"DROP SCHEMA {schema} CASCADE");

        private async Task ExecuteAsync(string sql)
        {
            await using var postgres = new NpgsqlConnection(connection);
            await postgres.OpenAsync(Ct);
            await using var command = new NpgsqlCommand(sql, postgres);
            await command.ExecuteNonQueryAsync(Ct);
        }
    }
}
