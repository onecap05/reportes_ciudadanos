using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Application.Management;
using static UrbanGo.Incident.Api.Management.MunicipalAuthorization;

namespace UrbanGo.Incident.Api.Management;

internal static class ItineraryEndpoints
{
    private const long MaximumSnapshotBytes = 5 * 1024 * 1024;
    private sealed record SaveItinerary(Guid Id, RoutePreview? Preview);

    public static void MapRouteItineraries(this RouteGroupBuilder municipal, WebApplication app)
    {
        var routes = municipal.MapGroup("/routes");
        routes.MapGet("", (HttpContext http, [FromServices] IRouteItineraries store, CancellationToken ct) => ListAsync(http, store, false, ct));
        routes.MapGet("/{id:guid}", (Guid id, HttpContext http, [FromServices] IRouteItineraries store, CancellationToken ct) =>
            DetailAsync(id, http, store, false, ct));
        routes.MapGet("/orders", OrdersAsync);
        routes.MapGet("/address", AddressAsync);
        routes.MapPost("", SaveAsync);
        routes.MapPost("/{id:guid}/publish", (Guid id, ItineraryChange input, HttpContext http,
            [FromServices] IRouteItineraries store, [FromServices] IdentitySessionClient identity, CancellationToken ct) =>
            ChangeAsync(id, input, http, store, identity, true, ct));
        routes.MapPost("/{id:guid}/cancel", (Guid id, ItineraryChange input, HttpContext http,
            [FromServices] IRouteItineraries store, [FromServices] IdentitySessionClient identity, CancellationToken ct) =>
            ChangeAsync(id, input, http, store, identity, false, ct));
        var worker = app.MapGroup("/worker/municipalities/{municipalityId:guid}/routes")
            .AddEndpointFilter((context, next) => AuthorizeAsync(context, next, "worker"));
        worker.MapGet("", (HttpContext http, [FromServices] IRouteItineraries store, CancellationToken ct) => ListAsync(http, store, true, ct));
        worker.MapGet("/{id:guid}", (Guid id, HttpContext http, [FromServices] IRouteItineraries store, CancellationToken ct) =>
            DetailAsync(id, http, store, true, ct));
    }

    private static async Task<IResult> ListAsync(HttpContext http, IRouteItineraries store, bool worker, CancellationToken ct)
    {
        var actor = Actor(http);
        var parameters = new WorkflowParameters(http.Request.Query);
        var page = parameters.Page();
        return parameters.Errors.Count != 0 ? Results.ValidationProblem(parameters.Errors) :
            Results.Ok(await store.ListAsync(actor.MunicipalityId, worker ? actor.Id : null, page, ct));
    }

    private static async Task<IResult> DetailAsync(Guid id, HttpContext http, IRouteItineraries store, bool worker, CancellationToken ct)
    {
        var actor = Actor(http);
        var result = await store.ReadAsync(actor.MunicipalityId, id, worker ? actor.Id : null, ct);
        return result is null ? Results.NotFound() : Results.Ok(result);
    }

    private static async Task<IResult> OrdersAsync(Guid workerId, Guid? crewId, HttpContext http, [FromServices] IRouteItineraries store,
        [FromServices] IdentitySessionClient identity, CancellationToken ct)
    {
        var actor = Actor(http);
        var parameters = new WorkflowParameters(http.Request.Query);
        var page = parameters.Page();
        if (parameters.Errors.Count != 0) return Results.ValidationProblem(parameters.Errors);
        var rejection = await VerifyWorkerAsync(http, identity, actor.MunicipalityId, workerId, ct);
        return rejection ?? Results.Ok(await store.OrdersAsync(actor.MunicipalityId, workerId, page, ct, crewId));
    }

    private static async Task<IResult> AddressAsync(string? query, HttpContext http,
        [FromServices] GeoapifyAutocomplete geocoder, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "no-store";
        if (!geocoder.IsConfigured) return Results.Ok(new { status = "not_configured" });
        if (query is null) return Results.Ok(new { status = "available" });
        var text = query.Trim();
        if (text.Length is < 3 or > 140) return Results.BadRequest(new { message = "Escribe de 3 a 140 caracteres de la dirección." });
        return Results.Ok(await geocoder.SearchAsync(text, ct));
    }

    private static async Task<IResult> SaveAsync(HttpContext http, [FromServices] RoutePreviewGrant grant,
        [FromServices] IRouteItineraries store, [FromServices] IdentitySessionClient identity, CancellationToken ct)
    {
        if (http.Request.ContentLength > MaximumSnapshotBytes) return Results.StatusCode(413);
        if (http.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } size)
            size.MaxRequestBodySize = MaximumSnapshotBytes;
        if (!http.Request.HasJsonContentType()) return Results.StatusCode(415);
        SaveItinerary? input;
        try { input = await http.Request.ReadFromJsonAsync<SaveItinerary>(ct); }
        catch (JsonException) { return Results.BadRequest(); }
        catch (Microsoft.AspNetCore.Http.BadHttpRequestException error) when (error.StatusCode == 413) { return Results.StatusCode(413); }
        var actor = Actor(http);
        if (input?.Preview is not { } preview || input.Id == Guid.Empty || preview.MunicipalityId != actor.MunicipalityId)
            return Results.BadRequest();
        var digest = RoutePreviewGrant.Digest(preview);
        var existing = await store.ReplayAsync(actor.MunicipalityId, actor.Id, input.Id, digest, ct);
        if (existing is not null) return Results.Ok(existing);
        if (!grant.Allows(preview.SaveToken, actor.Id, digest))
            return Results.Problem(statusCode: 422, title: "La vista previa cambió o caducó. Calcula nuevamente el recorrido.");
        var rejection = await VerifyWorkerAsync(http, identity, actor.MunicipalityId, preview.WorkerId, ct);
        if (rejection is not null) return rejection;
        var saved = await store.SaveAsync(actor.MunicipalityId, actor.Id, input.Id, preview with { SaveToken = null }, digest, ct);
        return Results.Created($"/api/incidents/municipalities/{actor.MunicipalityId}/routes/{saved.Id}", saved);
    }

    private static async Task<IResult> ChangeAsync(Guid id, ItineraryChange input, HttpContext http, IRouteItineraries store,
        IdentitySessionClient identity, bool publish, CancellationToken ct)
    {
        if (input.Revision < 1 || input.ReplacesId == id) return Results.BadRequest();
        var actor = Actor(http);
        if (publish)
        {
            var item = await store.FindAsync(actor.MunicipalityId, id, ct);
            if (item is null) return Results.NotFound();
            var rejection = await VerifyWorkerAsync(http, identity, actor.MunicipalityId, item.WorkerId, ct);
            if (rejection is not null) return rejection;
        }
        try { return Results.Ok(await store.ChangeAsync(actor.MunicipalityId, id, input, publish, ct)); }
        catch (ItineraryNotFound) { return Results.NotFound(); }
    }

    private static async Task<IResult?> VerifyWorkerAsync(HttpContext http, IdentitySessionClient identity,
        Guid municipality, Guid worker, CancellationToken ct)
    {
        if (worker == Guid.Empty) return Results.BadRequest();
        var (outcome, eligible) = await identity.VerifyWorkerAsync(http.Request.Headers.Authorization.ToString(), municipality, worker, ct);
        if (outcome != SessionOutcome.Authenticated) return Rejected(http, outcome);
        return eligible ? null : Results.Problem(statusCode: 422, title: "El trabajador ya no está autorizado en este municipio.");
    }
}
