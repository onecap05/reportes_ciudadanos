using System.Net;
using System.Net.Http.Json;
using System.Text;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Application.Incidents;
using UrbanGo.Incident.Application.Messaging;
using UrbanGo.Incident.Application.Reports;
using Xunit;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Tests;

public sealed class ReportWorkflowTests
{
    private static readonly ReportInput Valid = new("Bache", "Daño vial", "pothole", 19.53, -96.92);
    private static CancellationToken Ct => CancellationToken.None;

    [Fact]
    public async Task Requires_each_field_before_contacting_geospatial_or_postgres()
    {
        using var client = CreateHttpClient(_ => throw new InvalidOperationException("No debe consultar Geospatial."));
        var application = CreateApplication(client);
        var result = await application.RegisterAsync(Guid.NewGuid(), new ReportInput(null, null, null, null, null), Ct);

        Assert.NotNull(result.Errors);
        Assert.Equal(new[] { "categoryCode", "description", "latitude", "longitude", "title" }, result.Errors.Keys.Order());
    }

    [Fact]
    public async Task Rejects_length_category_and_coordinate_errors_and_preserves_the_limits()
    {
        using var client = CreateHttpClient(_ => throw new InvalidOperationException("No debe consultar Geospatial."));
        var result = await CreateApplication(client).RegisterAsync(Guid.NewGuid(),
            new ReportInput(new string('T', 161), new string('D', 501), "unknown", double.NaN, 181), Ct);

        Assert.NotNull(result.Errors);
        Assert.Equal(5, result.Errors.Count);
        Assert.Empty(new ReportInput(new string('T', 160), new string('D', 500), "other", -90, 180).Validate());
    }

    [Theory]
    [InlineData(200, """{"valid":false,"reason":"inactive_municipality","municipality":null}""", TerritoryOutcome.InactiveMunicipality)]
    [InlineData(200, """{"valid":false,"reason":"outside_coverage","municipality":null}""", TerritoryOutcome.OutsideCoverage)]
    [InlineData(409, """{"reason":"ambiguous_territory","matchType":"boundary"}""", TerritoryOutcome.AmbiguousTerritory)]
    [InlineData(409, """{"reason":"ambiguous_territory","matchType":"interior"}""", TerritoryOutcome.AmbiguousTerritory)]
    [InlineData(400, "{}", TerritoryOutcome.InvalidCoordinates)]
    [InlineData(200, """{"valid":true,"reason":"inside","municipality":{"id":"00000000-0000-0000-0000-000000000000"}}""", TerritoryOutcome.Unavailable)]
    public async Task Territorial_rejections_prevent_any_persistence(int status, string json, TerritoryOutcome expected)
    {
        using var client = CreateHttpClient(request =>
        {
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("/locations/validate", request.RequestUri!.AbsolutePath);
            return Json((HttpStatusCode)status, json);
        });

        var result = await CreateApplication(client).RegisterAsync(Guid.NewGuid(), Valid, Ct);

        Assert.Null(result.Report);
        Assert.Equal(expected, result.Rejection?.Outcome);
    }

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError)]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    public async Task Retries_transient_geospatial_status_once_then_fails_closed(HttpStatusCode status)
    {
        var calls = 0;
        using var client = CreateHttpClient(_ =>
        {
            calls++;
            return Json(status, "{}");
        });

        var result = await CreateApplication(client).RegisterAsync(Guid.NewGuid(), Valid, Ct);

        Assert.Equal(TerritoryOutcome.Unavailable, result.Rejection?.Outcome);
        Assert.Equal(2, calls);
    }

    [Fact]
    public async Task Retries_a_network_failure_and_accepts_a_unique_boundary_with_the_authoritative_uuid()
    {
        var municipalityId = Guid.NewGuid();
        var calls = 0;
        using var client = CreateHttpClient(request =>
        {
            Assert.NotNull(request.Content);
            if (++calls == 1)
                throw new HttpRequestException("Dependency unavailable");
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { valid = true, reason = "boundary", municipality = new { id = municipalityId } })
            };
        });

        var result = await new GeospatialTerritoryClient(client).ValidateAsync(19.53, -96.92, Ct);

        Assert.Equal(new TerritoryValidation(TerritoryOutcome.Boundary, municipalityId), result);
        Assert.Equal(2, calls);
    }

    [Fact]
    public async Task A_cancelled_request_does_not_retry_or_persist()
    {
        using var cancellation = new CancellationTokenSource();
        var calls = 0;
        using var client = CreateHttpClient(_ =>
        {
            calls++;
            cancellation.Cancel();
            throw new OperationCanceledException(cancellation.Token);
        });

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            CreateApplication(client).RegisterAsync(Guid.NewGuid(), Valid, cancellation.Token));
        Assert.Equal(1, calls);
    }

    [Fact]
    public async Task Does_not_contact_identity_without_bearer_credentials()
    {
        using var client = CreateHttpClient(_ => throw new InvalidOperationException("No debe consultar Identity."));

        foreach (var authorization in new[] { "", "Basic demo", "Bearer" })
            Assert.Equal(SessionOutcome.Unauthorized, (await new IdentitySessionClient(client).VerifyAsync(authorization, Ct)).Outcome);
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized, nameof(SessionOutcome.Unauthorized))]
    [InlineData(HttpStatusCode.Forbidden, nameof(SessionOutcome.Forbidden))]
    [InlineData(HttpStatusCode.ServiceUnavailable, nameof(SessionOutcome.Unavailable))]
    public async Task Passes_the_bearer_to_identity_and_honors_its_decision(HttpStatusCode status, string outcome)
    {
        using var client = CreateHttpClient(request =>
        {
            Assert.Equal("/me", request.RequestUri!.AbsolutePath);
            Assert.Equal("Bearer fixture-token", request.Headers.Authorization!.ToString());
            return Json(status, "{}");
        });

        Assert.Equal(outcome, (await new IdentitySessionClient(client).VerifyAsync("Bearer fixture-token", Ct)).Outcome.ToString());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Only_a_verified_profile_supplies_the_author_uuid(bool emailVerified)
    {
        var id = Guid.NewGuid();
        using var client = CreateHttpClient(_ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = JsonContent.Create(new { id, emailVerified })
        });

        var result = await new IdentitySessionClient(client).VerifyAsync("Bearer fixture-token", Ct);
        Assert.Equal(emailVerified ? SessionOutcome.Authenticated : SessionOutcome.Forbidden, result.Outcome);
        Assert.Equal(emailVerified ? id : Guid.Empty, result.CitizenId);
    }

    private static CitizenReports CreateApplication(HttpClient http)
    {
        var repository = new RejectPersistence();
        return new(new GeospatialTerritoryClient(http), repository, repository, TimeProvider.System, new(repository));
    }

    private static HttpResponseMessage Json(HttpStatusCode status, string body) =>
        new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

    private static HttpClient CreateHttpClient(Func<HttpRequestMessage, HttpResponseMessage> response) =>
        new(new TestHandler(response)) { BaseAddress = new Uri("http://localhost") };

    private sealed class TestHandler(Func<HttpRequestMessage, HttpResponseMessage> response) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(response(request));
    }

    private sealed class RejectPersistence : IIncidentRepository, IReportRepository, IIncidentOutbox
    {
        private static InvalidOperationException Unexpected() => new("No debe acceder a PostgreSQL.");
        public void Add(IncidentAggregate incident) => throw Unexpected();
        public void Add(OutgoingIncidentEvent message) => throw Unexpected();
        public Task<IncidentAggregate?> FindAsync(Guid id, CancellationToken cancellationToken) => throw Unexpected();
        public Task SaveChangesAsync(CancellationToken cancellationToken) => throw Unexpected();
        public Task<long> NextFolioNumberAsync(CancellationToken cancellationToken) => throw Unexpected();
        public Task<IReadOnlyList<CitizenReport>> ListAsync(Guid citizenId, int offset, int limit, CancellationToken cancellationToken) =>
            throw Unexpected();
        public Task<CitizenReport?> FindAsync(Guid citizenId, Guid reportId, CancellationToken cancellationToken) => throw Unexpected();
        public Task<IReadOnlyList<PublicIncidentDetails>> PublicDetailsAsync(Guid[] incidentIds,
            CancellationToken cancellationToken) => throw Unexpected();
    }
}
