using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Api.Management;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Persistence;
using Xunit;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Tests;

public sealed class PersonnelReportTests
{
    [PostgresFact]
    public async Task Attributes_assignments_and_actions_independently_across_reassignment_and_crews()
    {
        var connection = Environment.GetEnvironmentVariable(PostgresFactAttribute.ConnectionVariable)!;
        var schema = $"incident_personnel_test_{Guid.NewGuid():N}";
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
            var first = Guid.NewGuid();
            var current = Guid.NewGuid();
            var teammate = Guid.NewGuid();
            var observer = Guid.NewGuid();
            var manager = Guid.NewGuid();
            var now = IncidentDomainTests.CreatedAt.ToUniversalTime();
            var incident = IncidentDomainTests.CreateIncident();
            var municipality = incident.MunicipalityId;
            var crew = new Crew(Guid.NewGuid(), municipality, "Cuadrilla de prueba", current, [current, teammate, observer], manager, now);
            db.Set<Crew>().Add(crew);
            db.Incidents.Add(incident);
            var transferred = new WorkOrder(Guid.NewGuid(), incident, first, manager, now, "Asignación original");
            transferred.Start(first, now.AddHours(1), "Inicio inicial");
            transferred.Reassign(current, crew.Id, manager, now.AddDays(1), "Reasignación");
            transferred.UpdateProgress(teammate, now.AddDays(1).AddHours(1), 80, "Avance de integrante", authorizedCrewMember: true);
            transferred.AttachResolutionPhoto(Guid.NewGuid(), "test/photo.jpg", "image/jpeg", 42, teammate, now.AddDays(1).AddHours(2));
            transferred.Complete(current, now.AddDays(1).AddHours(3), null, authorizedCrewMember: true);
            db.WorkOrders.Add(transferred);
            var pending = AddOrder(first, municipality, now.AddDays(1));
            var ongoing = AddOrder(first, municipality, now.AddDays(2));
            ongoing.Start(first, now.AddDays(2).AddHours(1), null);
            var alien = AddOrder(first, Guid.NewGuid(), now.AddDays(2));
            await db.SaveChangesAsync();
            var store = new PersonnelReportStore(db);
            var historical = await store.HistoricalWorkersAsync(municipality, default);
            Assert.Contains(first, historical);
            Assert.Contains(current, historical);
            Assert.Contains(teammate, historical);
            Assert.DoesNotContain(manager, historical);
            Assert.DoesNotContain(observer, historical);

            var main = await store.ReadAsync(municipality, first, now, now.AddDays(4), null, 0, 2, default);
            Assert.Equal(new PersonnelTotals(3, 1, 1, 1, 0, 2), main.Totals);
            Assert.Equal(2, main.NextOffset);
            Assert.Contains(main.Orders, row => row.Id == pending.Id && row.StartedAt is null && row.FinishedAt is null);
            Assert.Contains(main.Orders, row => row.Id == ongoing.Id && row.StartedAt != null && row.FinishedAt is null);
            var second = await store.ReadAsync(municipality, first, now, now.AddDays(4), null, 2, 2, default);
            Assert.Equal(main.Totals, second.Totals);
            var finished = Assert.Single(second.Orders);
            Assert.Equal(transferred.Id, finished.Id);
            Assert.Equal(now, finished.WorkerAssignedAt);
            Assert.Equal(teammate, finished.Evidence!.ActorId);
            Assert.Equal(manager, second.Activity.Single(row => row.Action == WorkOrderAction.Reassigned).ActorId);
            Assert.DoesNotContain(main.Orders.Concat(second.Orders), row => row.Id == alien.Id);
            var afterTransfer = await store.ReadAsync(municipality, first, now.AddDays(1), now.AddDays(4),
                WorkOrderStatus.Completed, 0, 10, default);
            Assert.Empty(afterTransfer.Orders);
            var crewWork = await store.ReadAsync(municipality, teammate, now.AddDays(1), now.AddDays(2), null, 0, 10, default);
            Assert.Null(Assert.Single(crewWork.Orders).WorkerAssignedAt);
            Assert.Equal(2, crewWork.Totals.EmployeeActions);
            var reassigned = await store.ReadAsync(municipality, current, now, now.AddDays(4), null, 0, 10, default);
            Assert.Equal(now.AddDays(1), Assert.Single(reassigned.Orders).WorkerAssignedAt);
            Assert.Empty((await store.ReadAsync(municipality, observer, now, now.AddDays(4), null, 0, 10, default)).Orders);
            Assert.False(await store.KnowsWorkerAsync(alien.MunicipalityId, teammate, default));
            await VerifyHttpAsync(scoped, municipality, first, manager, alien.MunicipalityId);

            WorkOrder AddOrder(Guid worker, Guid zone, DateTimeOffset at)
            {
                var linked = new IncidentAggregate(Guid.NewGuid(), zone, incident.CategoryCode, incident.Latitude, incident.Longitude, now);
                db.Incidents.Add(linked);
                var order = new WorkOrder(Guid.NewGuid(), linked, worker, manager, at, null);
                db.WorkOrders.Add(order);
                return order;
            }
        }
        finally
        {
            await using var drop = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", admin);
            await drop.ExecuteNonQueryAsync();
        }
    }

    private static async Task VerifyHttpAsync(string connection, Guid municipality, Guid worker, Guid manager, Guid otherMunicipality)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Services.AddDbContext<IncidentDbContext>(options => options.UseNpgsql(connection));
        builder.Services.AddScoped<PersonnelReportStore>();
        builder.Services.AddSingleton(new IdentitySessionClient(new HttpClient(new WorkOrderRouteTests.TestHandler(request =>
        {
            var path = request.RequestUri!.AbsolutePath;
            var isAdmin = request.Headers.Authorization?.Parameter == "municipal-test";
            if (path == "/me") return new HttpResponseMessage(HttpStatusCode.OK)
                { Content = JsonContent.Create(new { Id = isAdmin ? manager : worker, EmailVerified = true }) };
            if (path.StartsWith($"/municipalities/{otherMunicipality}/", StringComparison.Ordinal))
                return new HttpResponseMessage(HttpStatusCode.Forbidden);
            if (path.EndsWith("/access")) return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new
                {
                    MunicipalityId = municipality,
                    Roles = new[] { new { MunicipalityId = municipality, Role = isAdmin ? "municipal" : "worker" } }
                })
            };
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new[] { new { UserId = worker, Name = "María", Surname = "Prueba",
                    Role = "worker", IsSuspended = true, Email = "private@example.test" } })
            };
        })) { BaseAddress = new("http://identity") }));
        await using var app = builder.Build();
        app.MapGroup("/municipalities/{municipalityId:guid}")
            .AddEndpointFilter((context, next) => MunicipalAuthorization.AuthorizeAsync(context, next, "municipal"))
            .MapPersonnelReports();
        await app.StartAsync();

        using var browser = new HttpClient { BaseAddress = new(app.Urls.Single()) };
        browser.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "municipal-test");
        var path = $"/municipalities/{municipality}/personnel-reports";
        var directory = await browser.GetStringAsync(path + "/workers?limit=100");
        Assert.Contains("suspended", directory);
        Assert.DoesNotContain("private@example.test", directory);
        const string period = "?from=2020-01-01&to=2030-01-01";
        Assert.Equal(HttpStatusCode.OK, (await browser.GetAsync($"{path}/{worker}{period}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await browser.GetAsync($"{path}/{Guid.NewGuid()}{period}")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await browser.GetAsync($"{path}/{worker}{period}&limit=101")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await browser.GetAsync($"/municipalities/{otherMunicipality}/personnel-reports/workers")).StatusCode);
        browser.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "worker-test");
        Assert.Equal(HttpStatusCode.Forbidden, (await browser.GetAsync(path + "/workers")).StatusCode);
    }
}
