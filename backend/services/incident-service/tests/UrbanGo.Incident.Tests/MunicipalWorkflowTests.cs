using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Application.Messaging;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Messaging;
using UrbanGo.Incident.Infrastructure.Persistence;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class MunicipalWorkflowTests
{
    [PostgresFact]
    public async Task Worker_replays_are_scoped_and_record_exactly_one_activity_under_concurrency()
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        var schema = $"incident_worker_test_{Guid.NewGuid():N}";
        await using var admin = new NpgsqlConnection(connection);
        await admin.OpenAsync();
        await using var create = new NpgsqlCommand($"CREATE SCHEMA {schema}", admin);
        await create.ExecuteNonQueryAsync();
        try
        {
            var scoped = new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema }.ConnectionString;
            var options = new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(scoped).Options;
            await using var db = new IncidentDbContext(options);
            await db.Database.MigrateAsync();
            var incident = IncidentDomainTests.CreateIncident();
            var now = IncidentDomainTests.CreatedAt;
            var manager = Guid.NewGuid();
            var worker = Guid.NewGuid();
            var scope = new WorkScope(incident.MunicipalityId, worker);
            var report = incident.AddReport(Guid.NewGuid(), $"TEST-{Guid.NewGuid():N}", Guid.NewGuid(), "Bache", "Descripción de prueba", now,
                address: new ReportAddress("Calle de prueba"));
            var review = incident.Review(manager, now, null);
            var order = new WorkOrder(Guid.NewGuid(), incident, worker, manager, now, "Indicación municipal");
            var assignment = incident.Assign(order, null);
            db.Incidents.Add(incident);
            db.StatusHistory.AddRange(review, assignment);
            db.WorkOrders.Add(order);
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();
            var store = new WorkflowStore(db);
            var overview = await store.OverviewAsync(incident.MunicipalityId, now.AddDays(1), default);
            Assert.Equal(new CountByKey("Assigned", 1), Assert.Single(overview.Incidents));
            Assert.Equal(new CountByKey(incident.CategoryCode, 1), Assert.Single(overview.Categories));
            Assert.Equal(1, Assert.Single(overview.Daily).Count);
            Assert.Equal(new CountByKey("Assigned", 1), Assert.Single(overview.Orders));
            Assert.Equal(worker, Assert.Single(overview.Workers).WorkerId);
            Assert.Empty((await store.OverviewAsync(Guid.NewGuid(), now.AddDays(1), default)).Incidents);
            var details = Assert.IsType<OrderDetails>(await store.FindOrderAsync(scope, order.Id, default));
            Assert.Equal(report.Folio, details.Incident.Report?.Folio);
            Assert.Equal("Calle de prueba", details.Incident.Report?.Address?.Street);
            Assert.Equal(report.Description, details.Problem?.Description);
            Assert.Equal("Calle de prueba", details.Problem?.Address?.Street);
            Assert.Equal("Indicación municipal", details.LatestObservation);
            Assert.Null(await store.FindOrderAsync(scope with { WorkerId = Guid.NewGuid() }, order.Id, default));
            Assert.Equal(report.Description, (await store.FindOrderAsync(scope with { WorkerId = null }, order.Id, default))!.Problem?.Description);

            var started = Guid.NewGuid();
            Assert.Equal(2, (await Change(scope, 1, WorkOrderAction.Started, null, "Inicio", started))!.Revision);
            var progress = Guid.NewGuid();
            var replies = await Task.WhenAll(
                Change(scope, 2, WorkOrderAction.Progress, 50, "Avance", progress),
                Change(scope, 2, WorkOrderAction.Progress, 50, "Avance", progress));
            Assert.All(replies, item => Assert.Equal(3, item!.Revision));
            Assert.Equal(3, (await Change(scope, 1, WorkOrderAction.Started, null, " Inicio ", started))!.Revision);
            await Assert.ThrowsAsync<WorkflowConflict>(() => Change(scope, 2, WorkOrderAction.Progress, 60, "Avance", progress));
            await Assert.ThrowsAsync<WorkflowConflict>(() => Change(scope, 2, WorkOrderAction.Progress, 50, "Avance", Guid.NewGuid()));
            Assert.Null(await Change(scope with { MunicipalityId = Guid.NewGuid() }, 2, WorkOrderAction.Progress, 50, "Avance", progress));
            Assert.Null(await Change(scope with { WorkerId = Guid.NewGuid() }, 2, WorkOrderAction.Progress, 50, "Avance", progress));
            var complete = Guid.NewGuid();
            await Assert.ThrowsAsync<WorkflowConflict>(() => Change(scope, 3, WorkOrderAction.Completed, null, null, complete));
            await using (var photoDb = new IncidentDbContext(options))
            {
                var tracked = await photoDb.WorkOrders.SingleAsync(item => item.Id == order.Id);
                tracked.AttachResolutionPhoto(Guid.NewGuid(), "tests/photo.png", "image/png", 100, worker, now.ToUniversalTime());
                await photoDb.SaveChangesAsync();
            }
            Assert.Equal(WorkOrderStatus.Completed, (await Change(scope, 3, WorkOrderAction.Completed, null, null, complete))!.Status);
            Assert.Equal(4, (await Change(scope, 3, WorkOrderAction.Completed, null, null, complete))!.Revision);

            Assert.Equal(4, await db.WorkOrderActivity.CountAsync(item => item.OrderId == order.Id));
            Assert.Equal(1, await db.StatusHistory.CountAsync(item => item.IncidentId == incident.Id && item.NewStatus == IncidentStatus.InProgress));

            async Task<OrderSummary?> Change(WorkScope workScope, long revision, WorkOrderAction action, int? percentage,
                string? observation, Guid key)
            {
                await using var dbRequest = new IncidentDbContext(options);
                return await new MunicipalWorkflow(new WorkflowStore(dbRequest), TimeProvider.System, new IncidentEvents(new IncidentOutbox(dbRequest)))
                    .ChangeOrderAsync(workScope, order.Id, workScope.WorkerId!.Value, revision, action, percentage, observation, default, key);
            }
        }
        finally
        {
            await using var drop = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", admin);
            await drop.ExecuteNonQueryAsync();
        }
    }

    [PostgresFact]
    public async Task Completion_rejects_a_photo_from_a_previous_revision_until_refreshed()
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        var schema = $"incident_photo_test_{Guid.NewGuid():N}";
        await using var admin = new NpgsqlConnection(connection);
        await admin.OpenAsync();
        await using var create = new NpgsqlCommand($"CREATE SCHEMA {schema}", admin);
        await create.ExecuteNonQueryAsync();
        try
        {
            var scoped = new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema }.ConnectionString;
            var options = new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(scoped).Options;
            await using var db = new IncidentDbContext(options);
            await db.Database.MigrateAsync();
            var incident = IncidentDomainTests.CreateIncident();
            var now = IncidentDomainTests.CreatedAt;
            var manager = Guid.NewGuid();
            var worker = Guid.NewGuid();
            incident.AddReport(Guid.NewGuid(), $"QA-{Guid.NewGuid():N}", Guid.NewGuid(), "Bache", "Prueba de evidencia", now);
            var review = incident.Review(manager, now, null);
            var order = new WorkOrder(Guid.NewGuid(), incident, worker, manager, now, null);
            var assignment = incident.Assign(order, null);
            order.Start(worker, now, null);
            var started = incident.Start(order, null);
            order.AttachResolutionPhoto(Guid.NewGuid(), "qa/previous.png", "image/png", 100, worker, now);
            var previousRevision = order.Revision;
            order.UpdateProgress(worker, now.AddMinutes(1), 50, "Avance nuevo");
            Assert.Equal(TimeSpan.Zero, order.ResolutionPhotoAt!.Value.Offset);
            Assert.Equal(now.ToUniversalTime(), order.ResolutionPhotoAt.Value);
            Assert.Equal(previousRevision, order.ResolutionPhotoRevision);
            Assert.NotEqual(order.Revision, order.ResolutionPhotoRevision);
            db.Incidents.Add(incident);
            db.StatusHistory.AddRange(review, assignment, started);
            db.WorkOrders.Add(order);
            await db.SaveChangesAsync();
            var revision = order.Revision;
            db.ChangeTracker.Clear();
            var scope = new WorkScope(incident.MunicipalityId, worker);
            var workflow = new MunicipalWorkflow(new WorkflowStore(db), TimeProvider.System,
                new IncidentEvents(new IncidentOutbox(db)));
            await Assert.ThrowsAsync<WorkflowConflict>(() => workflow.ChangeOrderAsync(scope, order.Id, worker,
                revision, WorkOrderAction.Completed, null, null, default));
            db.ChangeTracker.Clear();
            var tracked = await db.WorkOrders.SingleAsync(item => item.Id == order.Id);
            Assert.Equal(TimeSpan.Zero, tracked.ResolutionPhotoAt!.Value.Offset);
            Assert.Equal(now.ToUniversalTime(), tracked.ResolutionPhotoAt.Value);
            Assert.Equal(WorkOrderStatus.InProgress, tracked.Status);
            Assert.Equal(revision, tracked.Revision);
            tracked.AttachResolutionPhoto(Guid.NewGuid(), "qa/current.png", "image/png", 101, worker, now.AddMinutes(2));
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();
            var completed = await workflow.ChangeOrderAsync(scope, order.Id, worker, revision,
                WorkOrderAction.Completed, null, null, default);
            Assert.NotNull(completed);
            Assert.Equal(WorkOrderStatus.Completed, completed.Status);
            Assert.Equal(100, completed.Progress);
            Assert.Equal(revision + 1, completed.Revision);
        }
        finally
        {
            await using var drop = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", admin);
            await drop.ExecuteNonQueryAsync();
        }
    }

    [Fact]
    public void Requires_review_and_completion_before_administrative_resolution()
    {
        var incident = IncidentDomainTests.CreateIncident();
        var now = IncidentDomainTests.CreatedAt;
        var admin = Guid.NewGuid();
        var worker = Guid.NewGuid();
        var order = new WorkOrder(Guid.NewGuid(), incident, worker, admin, now, "Asignación");
        Assert.Throws<WorkflowConflict>(() => incident.Assign(order, null));
        Assert.Equal(1, incident.Revision);

        Assert.Equal(IncidentStatus.Pending, incident.Review(admin, now, null).PreviousStatus);
        Assert.Equal(IncidentStatus.Assigned, incident.Assign(order, null).NewStatus);
        Assert.Throws<WorkflowConflict>(() => order.Start(Guid.NewGuid(), now, null));
        order.Start(worker, now, null);
        Assert.Equal(worker, incident.Start(order, "Inicio").ActorId);
        Assert.Throws<WorkflowConflict>(() => incident.Resolve(order, admin, now, null));
        order.UpdateProgress(worker, now.AddMinutes(1), 30, "Señalización colocada");
        Assert.Throws<WorkflowConflict>(() => order.UpdateProgress(worker, now, 29, null));
        order.Complete(worker, now, "Trabajo terminado");

        Assert.Equal(IncidentStatus.InProgress, incident.Status);
        Assert.Equal(100, order.Progress);
        Assert.Equal(now.AddMinutes(1).ToUniversalTime(), order.FinishedAt);
        Assert.Equal([WorkOrderAction.Assigned, WorkOrderAction.Started, WorkOrderAction.Progress, WorkOrderAction.Completed],
            order.Activity.Select(row => row.Action));
        Assert.Equal([admin, worker, worker, worker], order.Activity.Select(row => row.ActorId));
        var resolution = incident.Resolve(order, admin, now, "Verificado");
        Assert.Equal(IncidentStatus.Resolved, resolution.NewStatus);
        Assert.Equal(5, resolution.IncidentRevision);
        Assert.Equal(TimeSpan.Zero, resolution.OccurredAt.Offset);
        Assert.Throws<WorkflowConflict>(() => incident.Cancel(order, admin, now, "Cancelación"));
    }

    [Fact]
    public void Cancellation_stops_the_order_and_rejection_requires_review()
    {
        var incident = IncidentDomainTests.CreateIncident();
        var admin = Guid.NewGuid();
        var worker = Guid.NewGuid();
        var now = IncidentDomainTests.CreatedAt;
        Assert.Throws<WorkflowConflict>(() => incident.Reject(admin, now, "Incompatible"));
        incident.Review(admin, now, null);
        Assert.Throws<ArgumentException>(() => incident.Reject(admin, now, null));
        var order = new WorkOrder(Guid.NewGuid(), incident, worker, admin, now, null);
        incident.Assign(order, null);
        incident.Cancel(order, admin, now, "Trabajo suspendido");
        Assert.Equal(IncidentStatus.Cancelled, incident.Status);
        Assert.Equal(WorkOrderStatus.Cancelled, order.Status);
        Assert.Null(order.FinishedAt);
        Assert.Equal(WorkOrderAction.Cancelled, order.Activity[^1].Action);
        Assert.Equal(admin, order.Activity[^1].ActorId);
        Assert.Throws<WorkflowConflict>(() => order.Start(worker, now, null));
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized)]
    [InlineData(HttpStatusCode.Forbidden)]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    public async Task Identity_rejections_and_outages_do_not_grant_municipal_privileges(HttpStatusCode status)
    {
        var municipality = Guid.NewGuid();
        var worker = Guid.NewGuid();
        using var http = new HttpClient(new Responses(request =>
        {
            Assert.Equal("Bearer fixture-session", request.Headers.Authorization!.ToString());
            return new(status);
        })) { BaseAddress = new Uri("http://identity-service") };
        var client = new IdentitySessionClient(http);
        var expected = status switch
        {
            HttpStatusCode.Unauthorized => SessionOutcome.Unauthorized,
            HttpStatusCode.Forbidden => SessionOutcome.Forbidden,
            _ => SessionOutcome.Unavailable
        };
        Assert.Equal(expected, await client.VerifyRoleAsync("Bearer fixture-session", municipality, "municipal", default));
        Assert.Equal((expected, false), await client.VerifyWorkerAsync("Bearer fixture-session", municipality, worker, default));
    }

    [Fact]
    public async Task A_role_from_another_municipality_does_not_grant_access()
    {
        var municipalityId = Guid.NewGuid();
        using var http = new HttpClient(new Responses(request =>
        {
            Assert.Equal($"/municipalities/{municipalityId}/access", request.RequestUri!.AbsolutePath);
            return new(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { municipalityId, roles = new[] { new { municipalityId = Guid.NewGuid(), role = "worker" } } })
            };
        })) { BaseAddress = new Uri("http://identity-service") };
        Assert.Equal(SessionOutcome.Forbidden,
            await new IdentitySessionClient(http).VerifyRoleAsync("Bearer fixture-session", municipalityId, "worker", default));
    }

    private sealed class Responses(Func<HttpRequestMessage, HttpResponseMessage> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(send(request));
    }
}
