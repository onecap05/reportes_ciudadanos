using System.Net;
using System.Net.Http.Json;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Routing;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class OsrmRoadRouterTests
{
    private static readonly RoutePoint Origin = new(19.529, -96.919);
    private static readonly RoutePoint Stop = new(19.530, -96.920);
    private static readonly RoutePoint End = new(19.531, -96.918);
    private static readonly RoutePoint Outside = new(20, -96);
    private static CancellationToken Ct => CancellationToken.None;

    [Fact]
    public async Task Reads_directed_costs_and_returns_only_provider_geometry_waypoints_and_legs()
    {
        var paths = new List<string>();
        var router = Fake(uri =>
        {
            paths.Add(uri.PathAndQuery);
            return uri.AbsolutePath.StartsWith("/table/") ? Table() : Json(new
            {
                code = "Ok", waypoints = new[] { Waypoint(Origin), Waypoint(Stop) },
                routes = new[]
                {
                    new
                    {
                        distance = 121.5, duration = 15.2, legs = new[] { new { distance = 121.5, duration = 15.2 } },
                        geometry = new { type = "LineString", coordinates = new[] { new[] { -96.919, 19.529 }, new[] { -96.9198,19.5295 }, new[] { -96.92,19.53 } } }
                    }
                }
            });
        });
        var matrix = await router.MatrixAsync([Origin, Stop], Ct);
        Assert.Equal(new RoadCost(120, 15), matrix.Costs[0][1]);
        Assert.Null(matrix.Costs[1][0]);
        var route = await router.RouteAsync([Origin, Stop], Ct);
        Assert.Equal(new RoadCost(121.5, 15.2), Assert.Single(route.Legs));
        Assert.Equal(3, route.Geometry.Coordinates.Length);
        Assert.Equal("LineString", route.Geometry.Type);
        Assert.Equal(new[] { Origin, Stop }, route.Waypoints);
        Assert.Contains("-96.9190000,19.5290000;-96.9200000,19.5300000", paths[0]);
        Assert.Contains("annotations=duration,distance", paths[0]);
        Assert.DoesNotContain("fallback_speed", paths[0]);
        Assert.Contains("geometries=geojson", paths[1]);
    }

    [Fact]
    public async Task Recovers_partial_snapping_from_NoSegment_using_nearest_then_one_filtered_table()
    {
        var router = Fake(uri =>
        {
            var path = uri.AbsolutePath;
            var includesOutside = path.Contains("-96.0000000,20.0000000", StringComparison.Ordinal);
            if (includesOutside) return Json(new { code = "NoSegment" }, 400);
            if (path.StartsWith("/nearest/"))
                return Json(new { code = "Ok", waypoints = new[] { Waypoint(path.Contains("-96.9200000") ? Stop : Origin) } });
            return Table();
        });
        var matrix = await router.MatrixAsync([Origin, Outside, Stop], Ct);
        Assert.Equal([true, false, true], matrix.Snappable);
        Assert.Equal(new RoadCost(120, 15), matrix.Costs[0][2]);
        Assert.Null(matrix.Costs[0][1]);
    }

    [Theory]
    [InlineData(503, "routing_unavailable")]
    [InlineData(429, "routing_unavailable")]
    [InlineData(200, "routing_invalid_response")]
    public async Task Rejects_unsuccessful_or_malformed_matrices(int httpStatus, string reason)
    {
        var router = Fake(_ => Json(new { code = "Ok", durations = new[] { new[] { 5 } } }, httpStatus));
        Assert.Equal(reason, (await Assert.ThrowsAsync<RoutePlanningException>(() => router.MatrixAsync([Origin, Stop], Ct))).Reason);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Verifies_negative_zero_duration_table_distance_using_the_directed_route(bool reachable)
    {
        var router = Fake(uri =>
        {
            if (uri.AbsolutePath.StartsWith("/table/")) return ThreePointTable(-0.8, 0, 40, 4);
            Assert.Contains("-96.9190000,19.5290000;-96.9180000,19.5310000", uri.AbsolutePath);
            if (!reachable) return Json(new { code = "NoRoute" }, 400);
            return Json(new
            {
                code = "Ok", waypoints = new[] { Waypoint(Origin), Waypoint(End) },
                routes = new[]
                {
                    new
                    {
                        distance = 12.4, duration = 2.1, legs = new[] { new { distance = 12.4, duration = 2.1 } },
                        geometry = new { type = "LineString", coordinates = new[] { new[] { -96.919, 19.529 }, new[] { -96.918, 19.531 } } }
                    }
                }
            });
        });
        var matrix = await router.MatrixAsync([Origin, Stop, End], Ct);
        Assert.Equal(reachable ? new RoadCost(12.4, 2.1) : null, matrix.Costs[0][2]);
        Assert.Equal(new RoadCost(40, 4), matrix.Costs[2][0]);
        Assert.All(matrix.Snappable, value => Assert.True(value));
    }

    [Theory]
    [InlineData(-0.8, 2.0)]
    [InlineData(null, 2.0)]
    [InlineData(-0.8, null)]
    public async Task Rejects_other_invalid_matrix_costs(double? distance, double? duration)
    {
        var router = Fake(uri =>
        {
            Assert.StartsWith("/table/", uri.AbsolutePath);
            return ThreePointTable(distance, duration, 40, 4);
        });
        var error = await Assert.ThrowsAsync<RoutePlanningException>(() => router.MatrixAsync([Origin, Stop, End], Ct));
        Assert.Equal("routing_invalid_response", error.Reason);
    }

    [Theory]
    [InlineData(101, "itinerary_unreachable")]
    [InlineData(-1, "routing_invalid_response")]
    public async Task Distinguishes_a_snap_outside_the_limit_from_an_invalid_waypoint(double snap, string reason)
    {
        var router = Fake(_ => Json(new
        {
            code = "Ok",
            waypoints = new[] { Waypoint(Origin), Waypoint(Stop, snap), Waypoint(End) },
            routes = new[]
            {
                new
                {
                    distance = 80, duration = 10,
                    legs = new[] { new { distance = 40, duration = 5 }, new { distance = 40, duration = 5 } },
                    geometry = new { type = "LineString", coordinates = new[] { new[] { -96.919, 19.529 }, new[] { -96.920, 19.530 }, new[] { -96.918, 19.531 } } }
                }
            }
        }));
        Assert.Equal(reason, (await Assert.ThrowsAsync<RoutePlanningException>(() => router.RouteAsync([Origin, Stop, End], Ct))).Reason);
    }

    [Fact]
    public async Task Rejects_unreachable_or_malformed_final_routes()
    {
        var unreachable = Fake(_ => Json(new { code = "NoRoute" }, 400));
        Assert.Equal("itinerary_unreachable",
            (await Assert.ThrowsAsync<RoutePlanningException>(() => unreachable.RouteAsync([Origin, Stop], Ct))).Reason);
        var malformed = Fake(_ => Json(new { code = "Ok", routes = new[] { new { geometry = new { type = "Point", coordinates = new[] { 0, 0 } } } } }));
        Assert.Equal("routing_invalid_response",
            (await Assert.ThrowsAsync<RoutePlanningException>(() => malformed.RouteAsync([Origin, Stop], Ct))).Reason);
    }

    [RealOsrmFact]
    public async Task Uses_real_OSM_streets_for_a_multi_leg_Xalapa_route_and_excludes_a_point_outside_the_extract()
    {
        using var http = new HttpClient { BaseAddress = new(Environment.GetEnvironmentVariable("INCIDENT_TEST_OSRM_URL")!) };
        var router = new OsrmRoadRouter(http, new());
        var matrix = await router.MatrixAsync([Origin, Stop, End, Outside], Ct);
        Assert.Equal([true, true, true, false], matrix.Snappable);
        Assert.True(matrix.Costs[0][1] is { DistanceMeters: > 200, DurationSeconds: > 0 });
        Assert.Null(matrix.Costs[0][3]);
        var itinerary = await router.RouteAsync([Origin, Stop, End], Ct);
        Assert.Equal(2, itinerary.Legs.Length);
        Assert.True(itinerary.Geometry.Coordinates.Length > 3);
        Assert.InRange(itinerary.Total.DistanceMeters, 200, 15_000);
        Assert.InRange(itinerary.Total.DurationSeconds, 1, 3_000);

        var worker = Guid.NewGuid();
        var reachable = Order(Stop);
        var excluded = Order(Outside);
        var planner = WorkOrderRouteTests.Planner(router, new(), reachable, excluded);
        var preview = await planner.PreviewAsync(Guid.NewGuid(),
            new(Origin, End, [reachable.OrderId, excluded.OrderId], "efficient"), Ct);
        Assert.Equal("partial", preview.Status);
        Assert.Equal(reachable.OrderId, Assert.Single(preview.Stops).OrderId);
        Assert.Equal(new(excluded.OrderId, "off_network"), Assert.Single(preview.ExcludedOrders));
        Assert.Equal(itinerary.Total.DistanceMeters, preview.TotalDistanceMeters);
        Assert.Equal(itinerary.Total.DurationSeconds, preview.TravelDurationSeconds);

        var directed = await router.MatrixAsync([new(19.5265862, -96.9237455), new(19.5173086, -96.9410286)], Ct);
        Assert.NotNull(directed.Costs[0][1]);
        Assert.NotNull(directed.Costs[1][0]);
        Assert.NotEqual(directed.Costs[0][1], directed.Costs[1][0]);

        var nearbyOrders = Enumerable.Range(0, 20)
            .Select(index => Order(new(19.529 + index / 5 * 0.0001, -96.919 + index % 5 * 0.0001)))
            .ToArray();
        foreach (var count in new[] { 1, 2, 3, 20 })
        {
            var selected = count == 2 ? new[] { nearbyOrders[1], nearbyOrders[5] } : nearbyOrders.Take(count).ToArray();
            var routePlanner = WorkOrderRouteTests.Planner(router, new(), selected);
            foreach (var criterion in new[] { "efficient", "priority" })
            {
                var planned = await routePlanner.PreviewAsync(Guid.NewGuid(),
                    new(Origin, End, selected.Select(order => order.OrderId).ToArray(), criterion), Ct);
                Assert.Equal(count, planned.Stops.Count);
                Assert.Empty(planned.ExcludedOrders);
                Assert.True(planned.TotalDistanceMeters > 0);
            }
        }

        RouteOrder Order(RoutePoint point) => new(Guid.NewGuid(), Guid.NewGuid(), worker, WorkOrderStatus.Assigned,
            IncidentStatus.Assigned, point.Latitude, point.Longitude);
    }

    private static OsrmRoadRouter Fake(Func<Uri, HttpResponseMessage> answer) =>
        new(new HttpClient(new WorkOrderRouteTests.TestHandler(request => answer(request.RequestUri!))) { BaseAddress = new("http://osrm") }, new());

    private static HttpResponseMessage Table() => Json(new
    {
        code = "Ok", distances = new double?[][] { [0, 120], [null, 0] }, durations = new double?[][] { [0, 15], [null, 0] },
        sources = new[] { Waypoint(Origin), Waypoint(Stop) }, destinations = new[] { Waypoint(Origin), Waypoint(Stop) }
    });

    private static HttpResponseMessage ThreePointTable(double? distance02, double? duration02, double? distance12, double? duration12) => Json(new
    {
        code = "Ok",
        distances = new double?[][] { [0, 30, distance02], [30, 0, distance12], [40, 40, 0] },
        durations = new double?[][] { [0, 3, duration02], [3, 0, duration12], [4, 4, 0] },
        sources = new[] { Waypoint(Origin), Waypoint(Stop), Waypoint(End) },
        destinations = new[] { Waypoint(Origin), Waypoint(Stop), Waypoint(End) }
    });

    private static object Waypoint(RoutePoint point, double distance = 0.1) => new { location = new[] { point.Longitude, point.Latitude }, distance };
    private static HttpResponseMessage Json(object content, int status = 200) => new((HttpStatusCode)status) { Content = JsonContent.Create(content) };

    private sealed class RealOsrmFactAttribute : FactAttribute
    {
        public RealOsrmFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("INCIDENT_TEST_OSRM_URL")))
                Skip = "Configura INCIDENT_TEST_OSRM_URL con la instancia de prueba de Xalapa.";
        }
    }
}
