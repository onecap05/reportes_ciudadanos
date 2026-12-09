using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Api.Management;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure;
using UrbanGo.Incident.Infrastructure.Persistence;
using Xunit;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Tests;

public sealed class IncidentPriorityTests
{
    private static readonly DateTimeOffset Now = new(2026, 1, 20, 12, 0, 0, TimeSpan.Zero);
    private static readonly Guid Municipality = Guid.NewGuid();
    private static readonly Guid OtherMunicipality = Guid.NewGuid();
    private static readonly Guid Actor = Guid.NewGuid();
    private static CancellationToken Ct => CancellationToken.None;
    private static readonly PriorityFilter DefaultFilter = new(null, null, null, false, new(0, 20));

    [PostgresFact]
    public async Task Scores_globally_in_Postgres_with_explanations_caps_order_filters_and_missing_inputs()
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        await using var db = new IncidentDbContext(new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(connection).Options);
        await using var tx = await db.Database.BeginTransactionAsync(Ct);
        var recent = Add(Municipality, IncidentCategory.Pothole, 0);
        var old = Add(Municipality, IncidentCategory.WaterLeak, 19);
        var tiedFirst = Add(Municipality, IncidentCategory.Pothole, 2, Guid.Parse("25147787-5845-46d6-87f1-4d33edc01111"));
        var tiedSecond = Add(Municipality, IncidentCategory.Pothole, 2, Guid.Parse("25147787-5845-46d6-87f1-4d33edc02222"));
        var assigned = Add(Municipality, IncidentCategory.Pothole, 1);
        var assignedOrder = Assign(assigned);
        var completed = Add(Municipality, IncidentCategory.Pothole, 1);
        var completedOrder = Assign(completed);
        completedOrder.Start(Actor, Now, null);
        completed.Start(completedOrder, null);
        completedOrder.Complete(Actor, Now, null);
        var resolved = Add(Municipality, IncidentCategory.Pothole, 25);
        var resolvedOrder = Assign(resolved);
        resolvedOrder.Start(Actor, Now, null);
        resolved.Start(resolvedOrder, null);
        resolvedOrder.Complete(Actor, Now, null);
        resolved.Resolve(resolvedOrder, Actor, Now, null);
        var cancelled = Add(Municipality, IncidentCategory.Other, 60);
        cancelled.Cancel(null, Actor, Now, "Fixture");
        var rejected = Add(Municipality, IncidentCategory.Other, 60);
        rejected.Review(Actor, Now, null);
        rejected.Reject(Actor, Now, "Fixture");
        var foreign = Add(OtherMunicipality, IncidentCategory.Pothole, 60);
        await db.SaveChangesAsync(Ct);
        await Community(old, 40, "high");
        await Community(recent, 0, "low");

        var geo = new ConcentrationSnapshot("available", Now.AddDays(-30), Now, 150, 3,
            [new(old.Id, 0, "high", 12), new(recent.Id, null, "isolated", null)]);
        var policy = new PriorityPolicy { CategoryWeights = new() { [IncidentCategory.WaterLeak] = 7 } };
        var priorities = new IncidentPriorities(new IncidentPriorityStore(db), new FixedGeo(geo), policy, new FixedClock());
        var all = await priorities.ListAsync(Municipality, DefaultFilter, Ct);
        Assert.Equal([old.Id, tiedFirst.Id, tiedSecond.Id, recent.Id, completed.Id, assigned.Id],
            all.Items.Select(row => row.IncidentId));
        Assert.Equal((97, "high", 40, "high"), (all.Items[0].Score, all.Items[0].Level,
            all.Items[0].Confirmations!.Value, all.Items[0].CommunityPriority));
        Assert.Equal([35, 20, 20, 7, 15, 0], all.Items[0].Factors.Select(row => row.Points));
        Assert.Contains("hotspot de concentración alta", all.Items[0].Explanation);
        Assert.Equal((0, "isolated"), (all.Items[3].Confirmations!.Value, all.Items[3].Concentration));
        Assert.Equal(("follow_active_order", true, 0), (all.Items[^1].SuggestedAction, all.Items[^1].HasActiveOrder, all.Items[^1].Score));
        Assert.Equal("review_completed_order", all.Items[^2].SuggestedAction);
        Assert.Equal("available", all.GeospatialStatus);
        Assert.Equal(Now, all.CalculatedAt);
        Assert.Equal(PriorityPolicy.Version, all.MethodologyVersion);
        Assert.Equal(all.Items.Select(row => row.Score), (await priorities.ListAsync(Municipality, DefaultFilter, Ct)).Items.Select(row => row.Score));

        var firstPage = await priorities.ListAsync(Municipality, DefaultFilter with { Page = new(0, 2) }, Ct);
        Assert.Equal(2, firstPage.NextOffset);
        var secondPage = await priorities.ListAsync(Municipality, DefaultFilter with { Page = new(2, 2) }, Ct);
        Assert.Equal([tiedSecond.Id, recent.Id], secondPage.Items.Select(row => row.IncidentId));
        Assert.Equal(assigned.Id, (await priorities.ListAsync(Municipality, DefaultFilter with { Ascending = true }, Ct)).Items[0].IncidentId);
        Assert.Equal(old.Id, Assert.Single((await priorities.ListAsync(Municipality,
            new(IncidentStatus.Pending, IncidentCategory.WaterLeak, "high", false, new(0, 10)), Ct)).Items).IncidentId);
        Assert.Empty((await priorities.ListAsync(Municipality, DefaultFilter with { Status = IncidentStatus.Resolved }, Ct)).Items);
        Assert.Equal(foreign.Id, Assert.Single((await priorities.ListAsync(OtherMunicipality, DefaultFilter, Ct)).Items).IncidentId);

        var fallback = new IncidentPriorities(new IncidentPriorityStore(db), new FixedGeo(ConcentrationSnapshot.Missing("unavailable")),
            policy, new FixedClock());
        var partial = await fallback.ListAsync(Municipality, DefaultFilter, Ct);
        Assert.Equal(("unavailable", 77), (partial.GeospatialStatus, partial.Items[0].Score));
        Assert.False(partial.Items[0].Factors.Single(factor => factor.Key == "concentration").Available);
        var noProjection = partial.Items.Single(row => row.IncidentId == tiedFirst.Id);
        Assert.Null(noProjection.Confirmations);
        Assert.False(noProjection.Factors.Single(factor => factor.Key == "community").Available);
        Assert.Equal(3, await db.WorkOrders.CountAsync(order => order.MunicipalityId == Municipality, Ct));

        IncidentAggregate Add(Guid municipality, string category, int age, Guid? id = null)
        {
            var incident = new IncidentAggregate(id ?? Guid.NewGuid(), municipality, category, 19.53, -96.92, Now.AddDays(-age));
            db.Incidents.Add(incident);
            return incident;
        }

        WorkOrder Assign(IncidentAggregate incident)
        {
            incident.Review(Actor, Now, null);
            var order = new WorkOrder(Guid.NewGuid(), incident, Actor, Actor, Now, null);
            incident.Assign(order, null);
            db.WorkOrders.Add(order);
            return order;
        }

        Task Community(IncidentAggregate incident, int confirmations, string level) => db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO incident_community_priority ("IncidentId","MunicipalityId","Revision","Score","Level","OccurredAt")
            VALUES ({incident.Id},{incident.MunicipalityId},1,{confirmations},{level},{Now})
            """, Ct);
    }

    [Fact]
    public async Task Http_route_uses_current_session_and_exact_role_and_scope_before_fetching_data()
    {
        var store = new EmptyStore();
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Services.AddIncidentPersistence("Host=unused;Database=incident_db");
        builder.Services.AddSingleton<IIncidentPriorityStore>(store);
        builder.Services.AddScoped<MunicipalWorkflow>();
        builder.Services.AddScoped<IOperationalEvidence>(_ => throw new InvalidOperationException("Evidence not used."));
        builder.Services.AddSingleton(new PriorityPolicy());
        builder.Services.AddSingleton<TimeProvider>(new FixedClock());
        builder.Services.AddSingleton<IPriorityConcentration>(new FixedGeo(ConcentrationSnapshot.Missing("unavailable")));
        builder.Services.AddScoped<IncidentPriorities>();
        builder.Services.AddSingleton(new IdentitySessionClient(new HttpClient(new FakeHttp(Identity)) { BaseAddress = new("http://identity") }));
        await using var app = builder.Build();
        app.MapMunicipalWorkflow();
        await app.StartAsync(Ct);
        using var browser = new HttpClient { BaseAddress = new(app.Urls.Single()) };
        Assert.Equal(HttpStatusCode.Unauthorized, await Get(null, Municipality));
        Assert.Equal(HttpStatusCode.Unauthorized, await Get("expired", Municipality));
        Assert.Equal(HttpStatusCode.Forbidden, await Get("unverified", Municipality));
        Assert.Equal(HttpStatusCode.Forbidden, await Get("citizen", Municipality));
        Assert.Equal(HttpStatusCode.Forbidden, await Get("worker", Municipality));
        Assert.Equal(HttpStatusCode.Forbidden, await Get("admin", OtherMunicipality));
        Assert.Equal(HttpStatusCode.ServiceUnavailable, await Get("identity-down", Municipality));
        Assert.Equal(HttpStatusCode.BadRequest, await Get("admin", Municipality, "?level=invalid&limit=101"));
        Assert.Empty(store.Calls);
        Assert.Equal(HttpStatusCode.OK, await Get("admin", Municipality, "?status=pending&categoryCode=pothole&level=low&offset=2&limit=3&order=asc"));
        Assert.Equal((Municipality, new PriorityFilter(IncidentStatus.Pending, IncidentCategory.Pothole, "low", true, new(2, 3))),
            Assert.Single(store.Calls));

        async Task<HttpStatusCode> Get(string? token, Guid municipality, string query = "")
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, $"/municipalities/{municipality}/incidents/priorities{query}");
            if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await browser.SendAsync(request, Ct);
            if (response.StatusCode == HttpStatusCode.OK) Assert.True(response.Headers.CacheControl?.NoStore);
            return response.StatusCode;
        }
    }

    [Theory]
    [InlineData(200, "available")]
    [InlineData(200, "invalid_response", true)]
    [InlineData(401, "unavailable")]
    [InlineData(404, "municipality_unavailable")]
    [InlineData(422, "input_limit")]
    [InlineData(503, "unavailable")]
    public async Task Concentration_preserves_exact_members_and_handles_failure(int statusCode, string state, bool wrongScope = false)
    {
        var clustered = Guid.NewGuid();
        var isolated = Guid.NewGuid();
        var client = new PriorityConcentrationClient(new HttpClient(new FakeHttp(request =>
        {
            Assert.Contains($"/internal/priority/concentration?municipalityId={Municipality}", request.RequestUri!.PathAndQuery);
            var response = new HttpResponseMessage((HttpStatusCode)statusCode);
            response.Content = JsonContent.Create(new
            {
                municipalityId = wrongScope ? OtherMunicipality : Municipality,
                from = Now.AddDays(-30), to = Now, epsMeters = 150, minPoints = 3,
                isolatedIncidentIds = new[] { isolated },
                clusters = new[] { new { clusterId = 0, level = "high", incidentCount = 1, incidentIds = new[] { clustered } } }
            });
            return response;
        })) { BaseAddress = new Uri("http://geo") }, new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?> { ["Geospatial:InternalToken"] = "test-credential" }).Build());
        var result = await client.ReadAsync(Municipality, Now, Ct);
        Assert.Equal(state, result.Status);
        if (state != "available") Assert.Empty(result.Membership);
        else Assert.Equal([new(isolated, null, "isolated", null), new IncidentConcentration(clustered, 0, "high", 1)], result.Membership);
    }

    private static HttpResponseMessage Identity(HttpRequestMessage request)
    {
        var token = request.Headers.Authorization?.Parameter;
        if (token == "expired") return new(HttpStatusCode.Unauthorized);
        if (token == "identity-down") return new(HttpStatusCode.ServiceUnavailable);
        if (request.RequestUri!.AbsolutePath == "/me")
            return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { id = Actor, emailVerified = token != "unverified" }) };
        if (token == "citizen" || request.RequestUri.AbsolutePath != $"/municipalities/{Municipality}/access")
            return new(HttpStatusCode.Forbidden);
        return new(HttpStatusCode.OK) { Content = JsonContent.Create(new
        {
            municipalityId = Municipality, roles = new[] { new { municipalityId = Municipality, role = token == "worker" ? "worker" : "municipal" } }
        }) };
    }

    private sealed class EmptyStore : IIncidentPriorityStore
    {
        public List<(Guid, PriorityFilter)> Calls { get; } = [];
        public Task<IReadOnlyList<PriorityRow>> ReadAsync(Guid municipalityId, PriorityFilter filter, PriorityPolicy policy,
            DateTimeOffset asOf, ConcentrationSnapshot concentration, CancellationToken ct)
        {
            Calls.Add((municipalityId, filter));
            return Task.FromResult<IReadOnlyList<PriorityRow>>([]);
        }
    }

    private sealed class FixedGeo(ConcentrationSnapshot snapshot) : IPriorityConcentration
    {
        public Task<ConcentrationSnapshot> ReadAsync(Guid municipalityId, DateTimeOffset asOf, CancellationToken ct) =>
            Task.FromResult(snapshot);
    }

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class FakeHttp(Func<HttpRequestMessage, HttpResponseMessage> reply) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(reply(request));
    }
}
