using System.Net;
using System.Net.Http.Json;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Domain.Incidents;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class MunicipalWorkflowTests
{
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
