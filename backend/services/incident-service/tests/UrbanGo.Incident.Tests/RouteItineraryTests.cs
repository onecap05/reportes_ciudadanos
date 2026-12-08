using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Api.Management;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Persistence;
using Xunit;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Tests;

public sealed class RouteItineraryTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 8, 18, 0, 0, TimeSpan.Zero);
    private static readonly RoutePoint Start = new(19.529, -96.919);
    private static readonly RoutePoint Stop = new(19.530, -96.920);
    private static CancellationToken Ct => CancellationToken.None;

    [Fact]
    public void Signed_preview_survives_http_json_and_rejects_changed_geometry_and_actor()
    {
        var grant = new RoutePreviewGrant(new EphemeralDataProtectionProvider());
        var actor = Guid.NewGuid();
        var signed = grant.Sign(Preview(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), true), actor);
        var wire = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        wire.Converters.Add(new JsonStringEnumConverter<WorkOrderStatus>());
        var returned = JsonSerializer.Deserialize<RoutePreview>(JsonSerializer.Serialize(signed, wire), wire)!;
        Assert.True(grant.Allows(returned.SaveToken, actor, RoutePreviewGrant.Digest(returned)));
        Assert.False(grant.Allows(returned.SaveToken, Guid.NewGuid(), RoutePreviewGrant.Digest(returned)));
        Assert.False(grant.Allows(returned.SaveToken, actor, RoutePreviewGrant.Digest(returned with { TotalDistanceMeters = 1 })));
        Assert.False(grant.Allows(returned.SaveToken, actor, RoutePreviewGrant.Digest(returned with { Geometry = new("LineString", [[0, 0], [1, 1]]) })));
    }

    [PostgresFact]
    public async Task Persists_retries_publishes_replaces_cancels_and_hides_reassigned_geometry()
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        await using var db = new IncidentDbContext(new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(connection).Options);
        var municipality = Guid.NewGuid();
        var worker = Guid.NewGuid();
        var admin = Guid.NewGuid();
        var incident = new IncidentAggregate(Guid.NewGuid(), municipality, IncidentCategory.Pothole, Stop.Latitude, Stop.Longitude, Now);
        incident.Review(admin, Now, null);
        var order = new WorkOrder(Guid.NewGuid(), incident, worker, admin, Now, null);
        incident.Assign(order, null);
        db.Incidents.Add(incident);
        db.WorkOrders.Add(order);
        await db.SaveChangesAsync(Ct);
        var store = new RouteItineraryStore(db, new FixedClock(), new IncidentPriorityStore(db), new MissingGeo(), new());
        try
        {
            var preview = Preview(municipality, worker, order.Id, incident.Id, true);
            Assert.Equal(order.Id, Assert.Single((await store.OrdersAsync(municipality, worker, new(0, 20), Ct)).Items).OrderId);
            Assert.Empty((await store.OrdersAsync(municipality, Guid.NewGuid(), new(0, 20), Ct)).Items);
            var id = Guid.NewGuid();
            var draft = await store.SaveAsync(municipality, admin, id, preview, "initial", Ct);
            Assert.Equal(ItineraryState.Draft, draft.State);
            Assert.Equal(draft, await store.SaveAsync(municipality, admin, id, preview, "initial", Ct));
            await Assert.ThrowsAsync<WorkflowConflict>(() => store.SaveAsync(municipality, admin, id, preview, "different", Ct));
            Assert.Null(await store.ReadAsync(municipality, id, worker, Ct));
            await Assert.ThrowsAsync<WorkflowConflict>(() => store.ChangeAsync(municipality, id, new(1), true, Ct));
            var published = await store.ChangeAsync(municipality, id, new(1, true), true, Ct);
            Assert.Equal((ItineraryState.Published, 2L), (published.State, published.Revision));
            Assert.Null(await store.ReadAsync(Guid.NewGuid(), id, worker, Ct));
            Assert.Null(await store.ReadAsync(municipality, id, Guid.NewGuid(), Ct));
            var publishedView = Assert.IsType<ItineraryView>(await store.ReadAsync(municipality, id, worker, Ct));
            Assert.NotNull(publishedView.Preview);
            Assert.Empty(publishedView.Preview.ExcludedOrders);

            var replacementId = Guid.NewGuid();
            await store.SaveAsync(municipality, admin, replacementId, preview, "replacement", Ct);
            await store.ChangeAsync(municipality, replacementId, new(1, true, id), true, Ct);
            Assert.Null(await store.ReadAsync(municipality, id, worker, Ct));
            Assert.Equal(replacementId, Assert.Single((await store.ListAsync(municipality, worker, new(0, 20), Ct)).Items).Id);
            await Assert.ThrowsAsync<WorkflowConflict>(() => store.ChangeAsync(municipality, replacementId, new(1), false, Ct));

            order.Start(worker, Now.AddHours(1), null);
            incident.Start(order, null);
            order.Complete(worker, Now.AddHours(2), null);
            await db.SaveChangesAsync(Ct);
            var completed = Assert.IsType<ItineraryView>(await store.ReadAsync(municipality, replacementId, worker, Ct));
            Assert.True(completed.NeedsReview);
            Assert.Equal(WorkOrderStatus.Completed, Assert.Single(completed.CurrentOrders).Status);
            Assert.NotNull(completed.Preview);
            await Assert.ThrowsAsync<WorkflowConflict>(() => store.SaveAsync(municipality, admin, Guid.NewGuid(), preview, "stale", Ct));

            await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE work_orders SET "WorkerId" = {Guid.NewGuid()} WHERE "Id" = {order.Id}""", Ct);
            var redacted = Assert.IsType<ItineraryView>(await store.ReadAsync(municipality, replacementId, worker, Ct));
            Assert.True(redacted.NeedsReview);
            Assert.Null(redacted.Preview);
            Assert.Empty(redacted.CurrentOrders);
            await store.ChangeAsync(municipality, replacementId, new(2), false, Ct);
            Assert.Null(await store.ReadAsync(municipality, replacementId, worker, Ct));
        }
        finally
        {
            await db.RouteItineraries.Where(item => item.MunicipalityId == municipality).ExecuteDeleteAsync(Ct);
            await db.WorkOrderActivity.Where(item => item.OrderId == order.Id).ExecuteDeleteAsync(Ct);
            await db.WorkOrders.Where(item => item.Id == order.Id).ExecuteDeleteAsync(Ct);
            await db.Incidents.Where(item => item.Id == incident.Id).ExecuteDeleteAsync(Ct);
        }
    }

    private static RoutePreview Preview(Guid municipality, Guid worker, Guid order, Guid incident, bool partial) =>
        new(municipality, "efficient", "work-order-routing-v1", "municipal-v1", "osrm", Now,
            partial ? "partial" : "complete", Start, null, [new(1, order, incident, WorkOrderStatus.Assigned, Stop, Stop, "high", 60)],
            partial ? [new(Guid.NewGuid(), "off_network")] : [], [new(1, Start, Stop, 200, 35)], 200, 35, null,
            new("LineString", [[Start.Longitude, Start.Latitude], [Stop.Longitude, Stop.Latitude]]), []) { WorkerId = worker };

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class MissingGeo : IPriorityConcentration
    {
        public Task<ConcentrationSnapshot> ReadAsync(Guid municipalityId, DateTimeOffset asOf, CancellationToken ct) =>
            Task.FromResult(ConcentrationSnapshot.Missing("unavailable"));
    }
}
