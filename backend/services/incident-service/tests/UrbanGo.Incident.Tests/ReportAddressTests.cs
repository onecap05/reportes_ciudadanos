using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Npgsql;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Persistence;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class ReportAddressTests
{
    [Fact]
    public void Legacy_requests_keep_the_same_serialized_input_for_idempotency()
    {
        var original = new { Title = "Bache", Description = "Daño", CategoryCode = "pothole",
            Latitude = 19.53, Longitude = -96.92, ExistingIncidentId = (Guid?)null };
        var input = new ReportInput(original.Title, original.Description, original.CategoryCode, original.Latitude, original.Longitude);
        Assert.Equal(JsonSerializer.Serialize(original), JsonSerializer.Serialize(input));
        Assert.Null(new ReportAddress("  ").Normalize());
        Assert.Contains("address", (input with { Address = new(PostalCode: new string('1', 17)) }).Validate());
    }

    [Fact]
    public async Task Geocoding_maps_partial_addresses_caches_and_limits_outbound_requests()
    {
        var calls = 0;
        using var geocoder = CreateGeocoder((request, _) =>
        {
            calls++;
            Assert.Equal("/reverse", request.RequestUri!.AbsolutePath);
            Assert.Contains("lat=19.530000&lon=-96.920000", request.RequestUri.Query);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("""
                    {"address":{"road":"Avenida Xalapa","house_number":"17","suburb":"Macuiltépetl",
                        "postcode":"91000","state":"Veracruz","municipality":"Xalapa"}}
                    """)
            });
        });
        var result = await geocoder.FindAsync(19.53, -96.92, default);
        Assert.Equal(new AddressSuggestion("suggested", new("Avenida Xalapa", "17", "Macuiltépetl",
            "91000", "Xalapa", "Veracruz")), result);
        Assert.Equal(result, await geocoder.FindAsync(19.53, -96.92, default));
        Assert.Equal("busy", (await geocoder.FindAsync(19.51, -96.92, default)).Status);
        Assert.Equal(1, calls);
    }

    [Fact]
    public async Task Missing_private_geocoder_keeps_manual_address_fallback()
    {
        using var geocoder = new NominatimReverseGeocoder(new ClientFactory((_, _) =>
            throw new InvalidOperationException("No se esperaba una llamada sin proveedor.")), new FrozenClock(),
            new ConfigurationBuilder().AddInMemoryCollection().Build());

        Assert.False(geocoder.CanSearch);
        Assert.Equal(new AddressSuggestion("not_configured"), await geocoder.FindAsync(19.53, -96.92, default));
    }

    [Fact]
    public async Task Geocoding_reports_failure_and_preserves_cancellation()
    {
        using var failed = CreateGeocoder((_, _) => throw new HttpRequestException());
        Assert.Equal(new AddressSuggestion("unavailable"), await failed.FindAsync(19.53, -96.92, default));

        using var cancellation = new CancellationTokenSource();
        using var cancelled = CreateGeocoder((_, token) =>
        {
            cancellation.Cancel();
            token.ThrowIfCancellationRequested();
            throw new InvalidOperationException("Se esperaba una cancelación.");
        });
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            cancelled.FindAsync(19.53, -96.92, cancellation.Token));
    }

    [PostgresFact]
    public async Task Migration_preserves_old_reports_and_stores_each_report_location_and_address()
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        var schema = $"incident_address_test_{Guid.NewGuid():N}";
        await using var admin = new NpgsqlConnection(connection);
        await admin.OpenAsync();
        await using var create = new NpgsqlCommand($"CREATE SCHEMA {schema}", admin);
        await create.ExecuteNonQueryAsync();
        try
        {
            var scoped = new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema }.ConnectionString;
            var options = new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(scoped).Options;
            await using var db = new IncidentDbContext(options);
            await db.GetService<IMigrator>().MigrateAsync("20261207003357_AddVideoEvidenceKind");
            var incidentId = Guid.NewGuid();
            var historicalId = Guid.NewGuid();
            var citizen = Guid.NewGuid();
            var municipality = Guid.NewGuid();
            var now = IncidentDomainTests.CreatedAt.ToUniversalTime();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO incidents ("Id", "MunicipalityId", "CategoryCode", "Latitude", "Longitude", "Status",
                    "CreatedAt", "UpdatedAt", "Revision")
                VALUES ({incidentId}, {municipality}, 'pothole', 19.53, -96.92, 'Pending', {now}, {now}, 1);
                INSERT INTO reports ("Id", "Folio", "CitizenId", "IncidentId", "Title", "Description", "CreatedAt")
                VALUES ({historicalId}, 'TEST-HISTORICO', {citizen}, {incidentId}, 'Bache', 'Registro previo', {now});
                """);
            await db.Database.MigrateAsync();
            var original = await new ReportRepository(db).FindAsync(citizen, historicalId, default);
            Assert.NotNull(original);
            Assert.Null(original.Address);
            Assert.Equal(19.53, original.Latitude);

            var incident = await db.Incidents.SingleAsync(row => row.Id == incidentId);
            var address = new ReportAddress(" Avenida Xalapa ", Neighborhood: "Macuiltépetl",
                Municipality: "Texto corregido por el ciudadano", Reference: "Frente a una farmacia");
            var report = incident.AddReport(Guid.NewGuid(), "TEST-NUEVO", citizen, "Bache", "Otro punto", now,
                latitude: 19.531, longitude: -96.919, address: address);
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();
            var saved = await new ReportRepository(db).FindAsync(citizen, report.Id, default);
            Assert.NotNull(saved);
            Assert.Equal(address.Normalize(), saved.Address);
            Assert.Equal(19.531, saved.Latitude);
            Assert.Equal(-96.919, saved.Longitude);
            Assert.Equal(municipality, saved.MunicipalityId);
        }
        finally
        {
            await using var drop = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", admin);
            await drop.ExecuteNonQueryAsync();
        }
    }

    private static NominatimReverseGeocoder CreateGeocoder(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> response) => new(
        new ClientFactory(response), new FrozenClock(), new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?> { ["ReverseGeocoding:Endpoint"] = "https://geocoder.example.test/reverse" }).Build());

    private sealed class ClientFactory(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> response)
        : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(new Handler(response));
    }

    private sealed class Handler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> response) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => response(request, cancellationToken);
    }

    private sealed class FrozenClock : TimeProvider
    {
        public override long GetTimestamp() => 0;
    }
}
