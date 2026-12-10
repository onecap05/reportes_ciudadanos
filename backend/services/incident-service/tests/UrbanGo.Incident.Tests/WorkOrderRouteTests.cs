using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Api.Management;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure;
using UrbanGo.Incident.Infrastructure.Persistence;
using Xunit;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Tests;

public sealed class WorkOrderRouteTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 8, 12, 0, 0, TimeSpan.Zero);
    private static readonly Guid Municipality = Guid.NewGuid();
    private static readonly Guid Worker = Guid.NewGuid();
    private static readonly RoutePoint Start = new(19.529, -96.919);
    private static readonly RoutePoint End = new(19.531, -96.918);
    private static readonly RouteOrder First = Order(1, new(19.530, -96.920));
    private static readonly RouteOrder Second = Order(2, new(19.532, -96.918));
    private static readonly RouteOrder Third = Order(3, new(19.533, -96.917));
    private static CancellationToken Ct => CancellationToken.None;

    [Theory]
    [InlineData("efficient", 1)]
    [InlineData("priority", 2)]
    public async Task Uses_road_costs_and_existing_priorities_with_deterministic_visits(string criterion, int firstOrder)
    {
        var roads = new StubRoads(CompleteMatrix(3, (0, 1, 20), (0, 2, 90)));
        var scores = new StubPriority(Score(First, "low", 12), Score(Second, "high", 60));
        var planner = Planner(roads, scores, Second, First);
        var result = await planner.PreviewAsync(Municipality, new(Start, null, [Second.OrderId, First.OrderId], criterion), Ct);
        var reversed = await planner.PreviewAsync(Municipality, new(Start, null, [First.OrderId, Second.OrderId], criterion), Ct);
        Assert.Equal(firstOrder == 1 ? First.OrderId : Second.OrderId, result.Stops[0].OrderId);
        Assert.Equal(result.Stops, reversed.Stops);
        Assert.Equal("complete", result.Status);
        Assert.Equal(Now, result.CalculatedAt);
        Assert.Equal(PriorityPolicy.Version, result.PriorityMethodologyVersion);
        Assert.NotNull(scores.LastFilter);
        Assert.Equal([First.IncidentId, Second.IncidentId], scores.LastFilter);
        Assert.Equal(2, result.Legs.Count);
        Assert.Equal(144, result.TravelDurationSeconds);
        Assert.Equal(370, result.TotalDistanceMeters);
        Assert.Null(result.WorkDurationSeconds);
        Assert.Equal("LineString", result.Geometry.Type);
        Assert.Equal(new[] { Start.Longitude, Start.Latitude }, result.Geometry.Coordinates[0]);
        Assert.Equal(Start, roads.Routed![0]);
        Assert.Equal(result.Stops[0].Position, roads.Routed[1]);
    }

    [Fact]
    public async Task One_order_with_final_point_has_two_legs_and_preserves_requested_coordinates()
    {
        var roads = new StubRoads(CompleteMatrix(3));
        var result = await Planner(roads, new(), First).PreviewAsync(Municipality, new(Start, End, [First.OrderId], "efficient"), Ct);
        Assert.Equal(First.OrderId, Assert.Single(result.Stops).OrderId);
        Assert.Equal(new[] { Start, First.Position, End }, roads.Routed);
        Assert.Equal(End, result.Legs[1].To);
        Assert.Equal(2, result.Legs.Count);
        Assert.Null(result.Stops[0].PriorityLevel);
        Assert.NotEmpty(result.Warnings);
    }

    [Fact]
    public async Task Returns_only_reachable_stops_and_classifies_off_network_and_disconnected_orders()
    {
        var matrix = CompleteMatrix(5);
        matrix.Snappable[2] = false;
        matrix.Costs[3][4] = null;
        var roads = new StubRoads(matrix);
        var result = await Planner(roads, new(), First, Second, Third).PreviewAsync(Municipality,
            new(Start, End, [Second.OrderId, Third.OrderId, First.OrderId], "priority"), Ct);
        Assert.Equal("partial", result.Status);
        Assert.Equal(First.OrderId, Assert.Single(result.Stops).OrderId);
        Assert.Equal([new(Second.OrderId, "off_network"), new UnplannedOrder(Third.OrderId, "not_connected_to_itinerary")],
            result.ExcludedOrders);
        Assert.Equal(new[] { Start, First.Position, End }, roads.Routed);
    }

    [Fact]
    public async Task Visits_a_one_way_branch_in_an_order_that_preserves_reachability()
    {
        var matrix = CompleteMatrix(3, (0, 1, 10), (0, 2, 90));
        matrix.Costs[1][2] = null;
        var route = await Planner(new StubRoads(matrix), new(), First, Second)
            .PreviewAsync(Municipality, new(Start, null, [First.OrderId, Second.OrderId], "efficient"), Ct);
        Assert.Equal([Second.OrderId, First.OrderId], route.Stops.Select(stop => stop.OrderId));
        Assert.Equal("complete", route.Status);
    }

    [Fact]
    public async Task Fixed_sequence_does_not_reorder_or_silently_omit_unreachable_stops()
    {
        var matrix = CompleteMatrix(3, (0, 1, 5), (0, 2, 60));
        var planner = Planner(new StubRoads(matrix), new(), First, Second);
        var input = new PlanRoute(Start, null, [Second.OrderId, First.OrderId], "efficient", true);
        var route = await planner.PreviewAsync(Municipality, input, Ct);
        Assert.True(route.FixedOrder);
        Assert.Equal(input.OrderIds, route.Stops.Select(stop => stop.OrderId));
        matrix.Costs[2][1] = null;
        await Rejected("fixed_order_unreachable", planner, input);
    }

    [Fact]
    public async Task Priority_weight_breaks_same_level_choices_without_changing_provider_durations()
    {
        var roads = new StubRoads(CompleteMatrix(3, (0, 1, 20), (0, 2, 45)));
        var scores = new StubPriority(Score(First, "high", 60), Score(Second, "high", 70));
        var orders = new StubOrders([First, Second]);
        var request = new PlanRoute(Start, null, [First.OrderId, Second.OrderId], "priority");
        var weighted = await Planner(roads, scores, First, Second).PreviewAsync(Municipality, request, Ct);
        var unweighted = await new WorkOrderRoutePlanner(orders, roads, scores, new StubGeo(), new(),
            new() { PrioritySecondsPerPoint = 0 }, new FixedClock()).PreviewAsync(Municipality, request, Ct);
        Assert.Equal(Second.OrderId, weighted.Stops[0].OrderId);
        Assert.Equal(First.OrderId, unweighted.Stops[0].OrderId);
        Assert.Equal(unweighted.TravelDurationSeconds, weighted.TravelDurationSeconds);
    }

    [Fact]
    public async Task Validates_request_and_rejects_unauthorized_or_ineligible_order_selection_before_routing()
    {
        var roads = new StubRoads(CompleteMatrix(3));
        var planner = Planner(roads, new(), First);
        await Rejected("invalid_coordinates", planner, new(new(91, -96), null, [First.OrderId], "efficient"));
        await Rejected("invalid_coordinates", planner, new(Start, new(19, double.NaN), [First.OrderId], "efficient"));
        await Rejected("invalid_criterion", planner, new(Start, null, [First.OrderId], "distance"));
        await Rejected("invalid_orders", planner, new(Start, null, [First.OrderId, First.OrderId], "efficient"));
        await Rejected("stop_limit", planner, new(Start, null, Enumerable.Range(0, 21).Select(_ => Guid.NewGuid()).ToArray(), "efficient"));
        await Rejected("orders_not_found", planner, new(Start, null, [First.OrderId, Second.OrderId], "efficient"));
        await Rejected("mixed_workers", Planner(roads, new(), First, Second with { WorkerId = Guid.NewGuid() }),
            new(Start, null, [First.OrderId, Second.OrderId], "efficient"));
        foreach (var status in new[] { WorkOrderStatus.Completed, WorkOrderStatus.Cancelled })
            await Rejected("orders_ineligible", Planner(roads, new(), First with { OrderStatus = status }),
                new(Start, null, [First.OrderId], "priority"));
        Assert.Equal(0, roads.MatrixCalls);
    }

    [Fact]
    public async Task Distinguishes_no_route_provider_timeout_and_request_cancellation()
    {
        var request = new PlanRoute(Start, null, [First.OrderId], "efficient");
        var roads = new StubRoads(CompleteMatrix(2)) { IsConfigured = false };
        await Rejected("routing_unavailable", Planner(roads, new(), First), request);
        roads.IsConfigured = true;
        roads.Matrix.Snappable[0] = false;
        await Rejected("start_off_network", Planner(roads, new(), First), request);
        roads.Matrix.Snappable[0] = true;
        roads.Matrix.Costs[0][1] = null;
        await Rejected("no_reachable_orders", Planner(roads, new(), First), request);

        var noEnd = new StubRoads(CompleteMatrix(3));
        noEnd.Matrix.Costs[0][2] = null;
        await Rejected("end_unreachable", Planner(noEnd, new(), First), request with { End = End });

        roads.WaitForCancellation = true;
        var planner = new WorkOrderRoutePlanner(new StubOrders([First]), roads, new StubPriority(), new StubGeo(),
            new(), new() { TimeoutSeconds = 1 }, new FixedClock());
        await Rejected("routing_timeout", planner, request);
        using var cancelled = new CancellationTokenSource();
        await cancelled.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => planner.PreviewAsync(Municipality, request, cancelled.Token));
    }

    [PostgresFact]
    public async Task Reads_orders_and_scores_from_selected_municipality_without_mutations()
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        await using var db = new IncidentDbContext(new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(connection).Options);
        await using var transaction = await db.Database.BeginTransactionAsync(Ct);
        var local = SaveOrder(Municipality, 4);
        var notSelected = SaveOrder(Municipality, 50);
        var foreign = SaveOrder(Guid.NewGuid(), 6);
        await db.SaveChangesAsync(Ct);
        var reader = new RouteOrderReader(db);
        var row = Assert.Single(await reader.ReadAsync(Municipality, [local.Id, foreign.Id], Ct));
        Assert.Equal((local.Id, local.IncidentId, Worker, WorkOrderStatus.Assigned), (row.OrderId, row.IncidentId, row.WorkerId, row.OrderStatus));
        Assert.Equal(Start, row.Position);

        var route = new WorkOrderRoutePlanner(reader, new StubRoads(CompleteMatrix(2)), new IncidentPriorityStore(db),
            new StubGeo(), new(), new(), new FixedClock());
        var result = await route.PreviewAsync(Municipality, new(Start, null, [local.Id], "priority"), Ct);
        Assert.Equal(local.Id, Assert.Single(result.Stops).OrderId);
        Assert.Equal(5, result.Stops[0].PriorityScore);
        await Rejected("orders_not_found", route, new(Start, null, [local.Id, foreign.Id], "priority"));
        db.ChangeTracker.Clear();
        var stored = await db.WorkOrders.Where(order => new[] { local.Id, notSelected.Id, foreign.Id }.Contains(order.Id)).ToArrayAsync(Ct);
        Assert.Equal(3, stored.Length);
        Assert.All(stored, order => Assert.Equal((WorkOrderStatus.Assigned, 1L), (order.Status, order.Revision)));

        WorkOrder SaveOrder(Guid municipality, int age)
        {
            var incident = new IncidentAggregate(Guid.NewGuid(), municipality, IncidentCategory.Pothole, Start.Latitude,
                Start.Longitude, Now.AddDays(-age));
            incident.Review(Worker, Now, null);
            var order = new WorkOrder(Guid.NewGuid(), incident, Worker, Worker, Now, null);
            incident.Assign(order, null);
            db.Incidents.Add(incident);
            db.WorkOrders.Add(order);
            return order;
        }
    }

    [Fact]
    public async Task Protected_http_contract_uses_Identity_before_body_and_provides_structured_errors()
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Services.AddIncidentPersistence("Host=unused;Database=incident_db");
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddScoped<MunicipalWorkflow>();
        builder.Services.AddScoped<IOperationalEvidence>(_ => throw new InvalidOperationException());
        builder.Services.AddScoped<IncidentPriorities>();
        builder.Services.AddDataProtection();
        builder.Services.AddSingleton<RoutePreviewGrant>();
        builder.Services.AddSingleton<ITerritoryValidator>(new RouteTerritory());
        builder.Services.AddSingleton(Planner(new StubRoads(CompleteMatrix(2)), new(), First));
        builder.Services.AddSingleton(new IdentitySessionClient(new HttpClient(new TestHandler(request =>
        {
            if (request.RequestUri!.AbsolutePath == "/me")
                return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { id = Worker, emailVerified = true }) };
            if (request.RequestUri.AbsolutePath != $"/municipalities/{Municipality}/access")
                return new(HttpStatusCode.Forbidden);
            var role = request.Headers.Authorization?.Parameter == "worker" ? "worker" : "municipal";
            return new(HttpStatusCode.OK) { Content = JsonContent.Create(new
                { municipalityId = Municipality, roles = new[] { new { municipalityId = Municipality, role } } }) };
        })) { BaseAddress = new("http://identity") }));
        await using var app = builder.Build();
        app.MapMunicipalWorkflow();
        await app.StartAsync(Ct);
        using var caller = new HttpClient { BaseAddress = new(app.Urls.Single()) };
        var path = $"/municipalities/{Municipality}/routes/preview";
        var input = new { start = Start, orderIds = new[] { First.OrderId }, criterion = "efficient" };
        var overview = $"/municipalities/{Municipality}/overview";
        Assert.Equal(HttpStatusCode.Unauthorized, (await caller.GetAsync(overview, Ct)).StatusCode);
        using (var workerOverview = new HttpRequestMessage(HttpMethod.Get, overview))
        {
            workerOverview.Headers.Authorization = new("Bearer", "worker");
            Assert.Equal(HttpStatusCode.Forbidden, (await caller.SendAsync(workerOverview, Ct)).StatusCode);
        }
        Assert.Equal(HttpStatusCode.Unauthorized, await Call(path, "", null));
        Assert.Equal(HttpStatusCode.Forbidden, await Call(path, input, "worker"));
        Assert.Equal(HttpStatusCode.Forbidden, await Call($"/municipalities/{Guid.NewGuid()}/routes/preview", input, "municipal"));
        Assert.Equal(HttpStatusCode.BadRequest, await Call(path, new { start = new { latitude = 19 }, input.orderIds, input.criterion }, "municipal"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Call(path, new string('a', 9000), "municipal"));
        Assert.Equal(HttpStatusCode.OK, await Call(path, input, "municipal"));

        async Task<HttpStatusCode> Call(string uri, object body, string? session)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, uri) { Content = JsonContent.Create(body) };
            if (session is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", session);
            using var response = await caller.SendAsync(request, Ct);
            if (response.IsSuccessStatusCode)
            {
                Assert.True(response.Headers.CacheControl?.NoStore);
                Assert.Contains("LineString", await response.Content.ReadAsStringAsync(Ct));
            }
            return response.StatusCode;
        }
    }

    internal static WorkOrderRoutePlanner Planner(IRoadRouter roads, StubPriority priority, params RouteOrder[] orders) =>
        new(new StubOrders(orders), roads, priority, new StubGeo(), new(), new(), new FixedClock());

    private static Task<RoutePlanningException> Failure(WorkOrderRoutePlanner planner, PlanRoute input) =>
        Assert.ThrowsAsync<RoutePlanningException>(() => planner.PreviewAsync(Municipality, input, Ct));
    private static async Task Rejected(string reason, WorkOrderRoutePlanner planner, PlanRoute input) =>
        Assert.Equal(reason, (await Failure(planner, input)).Reason);

    private static RouteOrder Order(int sequence, RoutePoint position) => new(Guid.Parse($"aaaaaaaa-0000-4000-a000-{sequence:D12}"),
        Guid.Parse($"bbbbbbbb-0000-4000-a000-{sequence:D12}"), Worker, WorkOrderStatus.Assigned, IncidentStatus.Assigned,
        position.Latitude, position.Longitude);

    private static PriorityRow Score(RouteOrder order, string level, int value) => new(order.IncidentId, "pothole", "Assigned",
        order.Latitude, order.Longitude, 1, 2, 0, "low", Now, 0, "isolated", null, null, 0, 0, 5,
        "Assigned", -8, value, level);

    private static RoadMatrix CompleteMatrix(int count, params (int From, int To, double Seconds)[] overrides)
    {
        var rows = Enumerable.Range(0, count).Select(from => Enumerable.Range(0, count)
            .Select(to => (RoadCost?)new RoadCost(from == to ? 0 : 100, from == to ? 0 : 50)).ToArray()).ToArray();
        foreach (var (from, to, seconds) in overrides) rows[from][to] = new(100, seconds);
        return new(rows, Enumerable.Repeat(true, count).ToArray());
    }

    private sealed class RouteTerritory : ITerritoryValidator
    {
        public Task<TerritoryValidation> ValidateAsync(
            double latitude, double longitude, CancellationToken cancellationToken) =>
            Task.FromResult(new TerritoryValidation(TerritoryOutcome.Inside, Municipality));
    }

    private sealed class StubOrders(RouteOrder[] orders) : IRouteOrderReader
    {
        public Task<IReadOnlyList<RouteOrder>> ReadAsync(Guid municipalityId, IReadOnlyList<Guid> ids, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<RouteOrder>>(orders.Where(order => ids.Contains(order.OrderId)).ToArray());
    }

    internal sealed class StubPriority(params PriorityRow[] scores) : IIncidentPriorityStore
    {
        public Guid[]? LastFilter { get; private set; }
        public Task<IReadOnlyList<PriorityRow>> ReadAsync(Guid municipalityId, PriorityFilter filter, PriorityPolicy policy,
            DateTimeOffset asOf, ConcentrationSnapshot concentration, CancellationToken ct)
        {
            LastFilter = filter.IncidentIds;
            return Task.FromResult<IReadOnlyList<PriorityRow>>(scores.Where(row => filter.IncidentIds!.Contains(row.IncidentId)).ToArray());
        }
    }

    private sealed class StubGeo : IPriorityConcentration
    {
        public Task<ConcentrationSnapshot> ReadAsync(Guid municipalityId, DateTimeOffset asOf, CancellationToken ct) =>
            Task.FromResult(ConcentrationSnapshot.Missing("unavailable"));
    }

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class StubRoads(RoadMatrix matrix) : IRoadRouter
    {
        public string Name => "fixture";
        public bool IsConfigured { get; set; } = true;
        public bool WaitForCancellation { get; set; }
        public RoadMatrix Matrix => matrix;
        public int MatrixCalls { get; private set; }
        public IReadOnlyList<RoutePoint>? Routed { get; private set; }
        public async Task<RoadMatrix> MatrixAsync(IReadOnlyList<RoutePoint> points, CancellationToken ct)
        {
            MatrixCalls++;
            if (WaitForCancellation) await Task.Delay(Timeout.InfiniteTimeSpan, ct);
            return matrix;
        }
        public Task<RoadPath> RouteAsync(IReadOnlyList<RoutePoint> points, CancellationToken ct)
        {
            Routed = points;
            var legs = Enumerable.Repeat(new RoadCost(185, 72), points.Count - 1).ToArray();
            var geometry = new RouteGeometry("LineString", points.Select(point => new[] { point.Longitude, point.Latitude }).ToArray());
            return Task.FromResult(new RoadPath(geometry, new(legs.Sum(leg => leg.DistanceMeters), legs.Sum(leg => leg.DurationSeconds)),
                legs, points.ToArray()));
        }
    }

    internal sealed class TestHandler(Func<HttpRequestMessage, HttpResponseMessage> answer) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(answer(request));
    }
}
