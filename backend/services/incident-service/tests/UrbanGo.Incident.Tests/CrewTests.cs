using System.Net;
using System.Net.Http.Json;
using UrbanGo.Incident.Api.Integrations;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Persistence;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class CrewTests
{
    [Fact]
    public void Crew_requires_unique_members_and_a_leader_in_the_team()
    {
        var worker = Guid.NewGuid();
        var other = Guid.NewGuid();
        Assert.False(Crew.Valid("Equipo", worker, [other]));
        Assert.False(Crew.Valid("Equipo", worker, [worker, worker]));
        Assert.False(Crew.Valid("  ", worker, [worker]));
        Assert.True(Crew.Valid("Equipo", worker, [worker, other]));
        var actor = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;
        var crew = new Crew(Guid.NewGuid(), Guid.NewGuid(), " Equipo ", worker, [worker, other], actor, now);
        Assert.Equal("Equipo", crew.Name);
        Assert.Equal(1L, crew.Revision);
        crew.Edit("Equipo 2", other, [other], actor, now.AddSeconds(1));
        Assert.Equal(other, Assert.Single(crew.Members).WorkerId);
        Assert.Equal(other, crew.LeaderId);
        Assert.Equal(2L, crew.Revision);
        crew.SetActive(false, actor, now.AddSeconds(2));
        Assert.False(crew.IsActive);
        Assert.Equal(3L, crew.Revision);
    }

    [Fact]
    public async Task Identity_requires_all_crew_members_to_be_active_in_the_requested_municipality()
    {
        var municipality = Guid.NewGuid();
        var active = Guid.NewGuid();
        var suspended = Guid.NewGuid();
        using var http = new HttpClient(new StaffResponse(municipality, active, suspended))
        { BaseAddress = new Uri("http://identity-service") };
        var identity = new IdentitySessionClient(http);
        Assert.Equal((SessionOutcome.Authenticated, true), await identity.VerifyWorkersAsync("Bearer fixture-session", municipality, [active], default));
        Assert.Equal((SessionOutcome.Authenticated, false), await identity.VerifyWorkersAsync("Bearer fixture-session", municipality, [active, suspended], default));
        Assert.Equal((SessionOutcome.Authenticated, false), await identity.VerifyWorkersAsync("Bearer fixture-session", municipality, [Guid.NewGuid()], default));
        Assert.Equal((SessionOutcome.Authenticated, false), await identity.VerifyWorkerAsync("Bearer fixture-session", municipality, suspended, default));
    }

    private sealed class StaffResponse(Guid municipality, Guid active, Guid suspended) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Assert.Equal($"/municipalities/{municipality:D}/staff", request.RequestUri!.AbsolutePath);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new[] { new { userId = active, role = "worker", isSuspended = false },
                    new { userId = suspended, role = "worker", isSuspended = true } })
            });
        }
    }

    [PostgresFact]
    public async Task Crew_members_persist_and_reads_are_scoped_to_municipality()
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        var schema = $"incident_crew_test_{Guid.NewGuid():N}";
        await using var admin = new NpgsqlConnection(connection);
        await admin.OpenAsync();
        await using (var create = new NpgsqlCommand($"CREATE SCHEMA {schema}", admin)) await create.ExecuteNonQueryAsync();
        try
        {
            var scoped = new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema }.ConnectionString;
            var options = new DbContextOptionsBuilder<IncidentDbContext>().UseNpgsql(scoped).Options;
            await using var db = new IncidentDbContext(options);
            await db.Database.MigrateAsync();
            var store = new CrewStore(db);
            var municipality = Guid.NewGuid();
            var worker = Guid.NewGuid();
            var other = Guid.NewGuid();
            var actor = Guid.NewGuid();
            var crew = new Crew(Guid.NewGuid(), municipality, "Prueba", worker, [worker, other], actor, DateTimeOffset.UtcNow);
            store.Add(crew);
            await store.SaveAsync(default);
            db.ChangeTracker.Clear();
            Assert.Null(await store.LoadAsync(Guid.NewGuid(), crew.Id, default));
            Assert.Empty(await store.ListAsync(Guid.NewGuid(), default));
            var loaded = Assert.IsType<Crew>(await store.LoadAsync(municipality, crew.Id, default));
            loaded.Edit("Actualizada", other, [other], actor, DateTimeOffset.UtcNow);
            await store.SaveAsync(default);
            db.ChangeTracker.Clear();
            var view = Assert.Single(await store.ListAsync(municipality, default));
            Assert.Equal(other, Assert.Single(view.MemberIds));
            Assert.Equal(2L, view.Revision);
        }
        finally
        {
            await using var drop = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", admin);
            await drop.ExecuteNonQueryAsync();
        }
    }
}
