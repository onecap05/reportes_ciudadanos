using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Api.Reports;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;
using static UrbanGo.Incident.Api.Management.MunicipalAuthorization;

namespace UrbanGo.Incident.Api.Management;

internal static class WorkflowEndpoints
{
    public static void MapMunicipalWorkflow(this WebApplication app)
    {
        var municipal = app.MapGroup("/municipalities/{municipalityId:guid}")
            .AddEndpointFilter((context, next) => AuthorizeAsync(context, next, "municipal"));
        municipal.MapPost("/routes/preview", RoutePlanningEndpoint.PreviewAsync);
        municipal.MapGet("/overview", (HttpContext http, IWorkflowStore store, TimeProvider clock, CancellationToken ct) =>
            store.OverviewAsync(Actor(http).MunicipalityId, clock.GetUtcNow(), ct));
        municipal.MapRouteItineraries(app);
        municipal.MapCrews();
        municipal.MapPersonnelReports();
        var incidents = municipal.MapGroup("/incidents");
        incidents.MapGet("", ListIncidentsAsync);
        incidents.MapGet("/priorities", ListPrioritiesAsync);
        incidents.MapGet("/{id:guid}", IncidentAsync);
        incidents.MapGet("/{id:guid}/reports", ReportsAsync);
        incidents.MapGet("/{id:guid}/history", HistoryAsync);
        incidents.MapPost("/{id:guid}/status", ChangeStatusAsync);
        incidents.MapPost("/{id:guid}/orders", AssignAsync);

        var photos = incidents.MapGroup("/{id:guid}/reports/{reportId:guid}/evidence");
        photos.MapGet("", (Guid id, Guid reportId, HttpContext http, IOperationalEvidence evidence, CancellationToken ct) =>
            ListEvidenceAsync(new EvidenceTarget.Municipal(Actor(http).MunicipalityId, id, reportId), http, evidence, ct));
        photos.MapMethods("/{evidenceId:guid}", ["GET", "HEAD"], (Guid id, Guid reportId, Guid evidenceId, HttpContext http, IOperationalEvidence evidence,
            CancellationToken ct) => EvidenceEndpoints.DownloadResultAsync(http, () =>
                evidence.DownloadAsync(new EvidenceTarget.Municipal(Actor(http).MunicipalityId, id, reportId), evidenceId, ct)));

        var orders = municipal.MapGroup("/orders");
        orders.MapGet("", (HttpContext http, IWorkflowStore store, CancellationToken ct) => ListOrdersAsync(false, http, store, ct));
        orders.MapGet("/{id:guid}", OrderAsync);
        orders.MapGet("/{id:guid}/activity", ActivityAsync);
        orders.MapPost("/{id:guid}/reassign", ReassignAsync);
        orders.MapGet("/{id:guid}/resolution-photo", RepairPhotoEndpoints.DownloadAsync);

        var workerCrews = app.MapGroup("/worker/municipalities/{municipalityId:guid}/crews")
            .AddEndpointFilter((context, next) => AuthorizeAsync(context, next, "worker"));
        workerCrews.MapGet("", async (HttpContext http, ICrewStore store, CancellationToken ct) =>
        {
            var actor = Actor(http);
            return (await store.ListAsync(actor.MunicipalityId, ct)).Where(crew => crew.IsActive && crew.MemberIds.Contains(actor.Id))
                .Select(crew => new { crew.Id, crew.Name, crew.LeaderId, MemberCount = crew.MemberIds.Length }).ToArray();
        });
        var worker = app.MapGroup("/worker/municipalities/{municipalityId:guid}/orders")
            .AddEndpointFilter((context, next) => AuthorizeAsync(context, next, "worker"));
        worker.MapGet("", (HttpContext http, IWorkflowStore store, CancellationToken ct) => ListOrdersAsync(false, http, store, ct));
        worker.MapGet("/history", (HttpContext http, IWorkflowStore store, CancellationToken ct) => ListOrdersAsync(true, http, store, ct));
        worker.MapGet("/{id:guid}", OrderAsync);
        worker.MapGet("/{id:guid}/activity", ActivityAsync);
        worker.MapPost("/{id:guid}/start", StartAsync);
        worker.MapPost("/{id:guid}/progress", ProgressAsync);
        worker.MapPost("/{id:guid}/complete", CompleteAsync);
        worker.MapPost("/{id:guid}/resolution-photo", RepairPhotoEndpoints.UploadAsync);
        worker.MapGet("/{id:guid}/resolution-photo", RepairPhotoEndpoints.DownloadAsync);
        worker.MapGet("/{id:guid}/evidence", (Guid id, HttpContext http, IOperationalEvidence evidence, CancellationToken ct) =>
            ListEvidenceAsync(new EvidenceTarget.Worker(Actor(http).MunicipalityId, id, Actor(http).Id), http, evidence, ct));
        worker.MapMethods("/{id:guid}/evidence/{evidenceId:guid}", ["GET", "HEAD"], (Guid id, Guid evidenceId, HttpContext http, IOperationalEvidence evidence,
            CancellationToken ct) => EvidenceEndpoints.DownloadResultAsync(http, () =>
                evidence.DownloadAsync(new EvidenceTarget.Worker(Actor(http).MunicipalityId, id, Actor(http).Id), evidenceId, ct)));
    }

    private static async Task<IResult> ListPrioritiesAsync(HttpContext http, IncidentPriorities priorities, CancellationToken ct)
    {
        var parameters = new WorkflowParameters(http.Request.Query);
        var filter = parameters.Priorities();
        if (parameters.Errors.Count != 0) return Results.ValidationProblem(parameters.Errors);
        return Results.Ok(await priorities.ListAsync(MunicipalAuthorization.Actor(http).MunicipalityId, filter, ct));
    }

    private static async Task<IResult> ListIncidentsAsync(HttpContext http, IWorkflowStore store, CancellationToken ct)
    {
        var parameters = new WorkflowParameters(http.Request.Query);
        var filter = parameters.IncidentFilter();
        return parameters.Errors.Count == 0
            ? Results.Ok(await store.ListIncidentsAsync(Actor(http).MunicipalityId, filter, ct))
            : Results.ValidationProblem(parameters.Errors);
    }

    private static async Task<IResult> IncidentAsync(Guid id, HttpContext http, IWorkflowStore store, CancellationToken ct)
        => Resource(await store.FindIncidentAsync(Actor(http).MunicipalityId, id, ct));

    private static Task<IResult> ReportsAsync(Guid id, HttpContext http, IWorkflowStore store, CancellationToken ct)
        => PagedAsync(http, page => store.ListReportsAsync(Actor(http).MunicipalityId, id, page, ct));

    private static Task<IResult> HistoryAsync(Guid id, HttpContext http, IWorkflowStore store, CancellationToken ct)
        => PagedAsync(http, page => store.ListHistoryAsync(Actor(http).MunicipalityId, id, page, ct));

    private static async Task<IResult> ChangeStatusAsync(Guid id, StatusRequest input, HttpContext http,
        MunicipalWorkflow workflow, CancellationToken ct)
    {
        var errors = WorkflowParameters.MutationErrors(input.Revision, input.Observation);
        if (!WorkflowParameters.ReadStatus(input.Status, out IncidentStatus status))
            errors["status"] = ["Envía un estado válido."];
        if ((status is IncidentStatus.Rejected or IncidentStatus.Cancelled) && string.IsNullOrWhiteSpace(input.Observation))
            errors["observation"] = ["Envía el motivo de rechazo o cancelación."];
        if (errors.Count != 0) return Results.ValidationProblem(errors);

        var actor = Actor(http);
        return Resource(await workflow.ChangeStatusAsync(actor.MunicipalityId, id, actor.Id, input.Revision,
            status, input.Observation, ct));
    }

    private static async Task<IResult> AssignAsync(Guid id, AssignmentRequest input, HttpContext http,
        IdentitySessionClient identity, ICrewStore crews, MunicipalWorkflow workflow, CancellationToken ct)
    {
        var errors = WorkflowParameters.MutationErrors(input.Revision, input.Observation);
        if (errors.Count != 0) return Results.ValidationProblem(errors);
        var actor = Actor(http);
        var target = await TargetAsync(input, http, identity, crews, ct);
        if (target.Error is not null) return target.Error;
        var order = await workflow.AssignAsync(actor.MunicipalityId, id, actor.Id, target.Worker,
            input.Revision, input.Observation, ct, input.CrewId, target.Members);
        return order is null ? Resource(order) : Results.Created($"/api/incidents/municipalities/{actor.MunicipalityId:D}/orders/{order.Id:D}", order);
    }

    private static async Task<IResult> ReassignAsync(Guid id, AssignmentRequest input, HttpContext http,
        IdentitySessionClient identity, ICrewStore crews, MunicipalWorkflow workflow, CancellationToken ct)
    {
        var errors = WorkflowParameters.MutationErrors(input.Revision, input.Observation);
        if (string.IsNullOrWhiteSpace(input.Observation)) errors["observation"] = ["Indica por qué cambias la asignación."];
        if (errors.Count != 0) return Results.ValidationProblem(errors);
        var target = await TargetAsync(input, http, identity, crews, ct);
        if (target.Error is not null) return target.Error;
        var actor = Actor(http);
        return Resource(await workflow.ReassignAsync(actor.MunicipalityId, id, actor.Id, target.Worker,
            input.CrewId, input.Revision, input.Observation!, ct, target.Members));
    }

    private static async Task<(Guid Worker, Guid[] Members, IResult? Error)> TargetAsync(AssignmentRequest input,
        HttpContext http, IdentitySessionClient identity, ICrewStore crews, CancellationToken ct)
    {
        var actor = Actor(http);
        var worker = input.WorkerId;
        Guid[] members = [worker];
        if (input.CrewId is { } crewId)
        {
            var crew = await crews.LoadAsync(actor.MunicipalityId, crewId, ct);
            if (crew is null || !crew.IsActive)
                return (Guid.Empty, [], Results.Problem(statusCode: 422, title: "Selecciona una cuadrilla activa de este municipio."));
            worker = crew.LeaderId;
            members = crew.Members.Select(member => member.WorkerId).ToArray();
        }
        if (worker == Guid.Empty) return (worker, [], Results.BadRequest(new { message = "Selecciona un trabajador o cuadrilla." }));
        var (outcome, eligible) = await identity.VerifyWorkersAsync(http.Request.Headers.Authorization.ToString(), actor.MunicipalityId, members, ct);
        if (outcome != SessionOutcome.Authenticated) return (worker, [], Rejected(http, outcome));
        if (!eligible) return (worker, [], Results.Problem(statusCode: 422, title: "El equipo tiene personal no habilitado. Revisa sus integrantes."));
        return (worker, members, null);
    }

    private static async Task<IResult> ListOrdersAsync(bool history, HttpContext http, IWorkflowStore store, CancellationToken ct)
    {
        var parameters = new WorkflowParameters(http.Request.Query);
        var filter = parameters.OrderFilter(history);
        return parameters.Errors.Count == 0 ? Results.Ok(await store.ListOrdersAsync(Actor(http).WorkScope, filter, ct))
            : Results.ValidationProblem(parameters.Errors);
    }

    private static async Task<IResult> OrderAsync(Guid id, HttpContext http, IWorkflowStore store, CancellationToken ct)
        => Resource(await store.FindOrderAsync(Actor(http).WorkScope, id, ct));

    private static Task<IResult> ActivityAsync(Guid id, HttpContext http, IWorkflowStore store, CancellationToken ct)
        => PagedAsync(http, page => store.ListActivityAsync(Actor(http).WorkScope, id, page, ct));

    private static Task<IResult> StartAsync(Guid id, OperationRequest input, HttpContext http, MunicipalWorkflow workflow, CancellationToken ct)
        => ChangeOrderAsync(WorkOrderAction.Started, id, input.Revision, input.Observation, null, http, workflow, ct);

    private static Task<IResult> ProgressAsync(Guid id, ProgressInput input, HttpContext http, MunicipalWorkflow workflow, CancellationToken ct)
        => ChangeOrderAsync(WorkOrderAction.Progress, id, input.Revision, input.Observation, input.Progress, http, workflow, ct);

    private static Task<IResult> CompleteAsync(Guid id, OperationRequest input, HttpContext http, MunicipalWorkflow workflow, CancellationToken ct)
        => ChangeOrderAsync(WorkOrderAction.Completed, id, input.Revision, input.Observation, null, http, workflow, ct);

    private static async Task<IResult> ChangeOrderAsync(WorkOrderAction action, Guid id, long revision, string? observation,
        int? progress, HttpContext http, MunicipalWorkflow workflow, CancellationToken ct)
    {
        var errors = WorkflowParameters.MutationErrors(revision, observation);
        if (action == WorkOrderAction.Progress && (progress is null or < 0 or > 99))
            errors["progress"] = ["Envía un avance entero entre 0 y 99."];
        Guid? operationId = null;
        if (http.Request.Headers.TryGetValue("Idempotency-Key", out var keys))
        {
            if (keys.Count != 1 || !Guid.TryParse(keys[0], out var key) || key == Guid.Empty)
                errors["idempotencyKey"] = ["Envía un UUID válido en Idempotency-Key."];
            else operationId = key;
        }
        if (errors.Count != 0) return Results.ValidationProblem(errors);

        var actor = Actor(http);
        return Resource(await workflow.ChangeOrderAsync(actor.WorkScope, id, actor.Id, revision, action, progress, observation, ct, operationId));
    }

    private static Task<IResult> ListEvidenceAsync(EvidenceTarget target, HttpContext http, IOperationalEvidence evidence,
        CancellationToken ct) => PagedAsync(http, page => evidence.ListAsync(target, page, ct));

    private static async Task<IResult> PagedAsync<T>(HttpContext http, Func<PageRequest, Task<Page<T>?>> read)
    {
        var parameters = new WorkflowParameters(http.Request.Query);
        var page = parameters.Page();
        return parameters.Errors.Count == 0 ? Resource(await read(page)) : Results.ValidationProblem(parameters.Errors);
    }

    private static IResult Resource<T>(T? result) where T : class => result is null
        ? Results.Problem(statusCode: 404, title: "Recurso no encontrado.")
        : Results.Ok(result);
}
