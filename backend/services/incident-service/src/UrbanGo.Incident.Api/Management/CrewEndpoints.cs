using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Infrastructure.Persistence;
using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;
using static UrbanGo.Incident.Api.Management.MunicipalAuthorization;

namespace UrbanGo.Incident.Api.Management;

internal static class CrewEndpoints
{
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    internal sealed record CrewInput(string? Name, Guid LeaderId, Guid[]? MemberIds, long Revision = 0);
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    internal sealed record CrewStateInput(bool? IsActive, long Revision);

    public static void MapCrews(this RouteGroupBuilder municipal)
    {
        var crews = municipal.MapGroup("/crews");
        crews.MapGet("", (HttpContext http, ICrewStore store, CancellationToken ct) =>
            store.ListAsync(Actor(http).MunicipalityId, ct));
        crews.MapGet("/{id:guid}", async (Guid id, HttpContext http, ICrewStore store, CancellationToken ct) =>
        {
            var crew = await store.LoadAsync(Actor(http).MunicipalityId, id, ct);
            return crew is null ? Missing() : Results.Ok(CrewView.From(crew));
        });
        crews.MapGet("/{id:guid}/history", async (Guid id, HttpContext http, IncidentDbContext db, CancellationToken ct) =>
        {
            var municipality = Actor(http).MunicipalityId;
            var rows = await db.Set<CrewAudit>().AsNoTracking().Where(row => row.MunicipalityId == municipality && row.CrewId == id)
                .OrderByDescending(row => row.Revision).Take(100).ToListAsync(ct);
            return rows.Select(row => new { row.Revision, row.ActorId, row.OccurredAt,
                Crew = System.Text.Json.JsonSerializer.Deserialize<CrewView>(row.Snapshot) }).ToArray();
        });
        crews.MapPost("", CreateAsync);
        crews.MapPut("/{id:guid}", EditAsync);
        crews.MapPost("/{id:guid}/state", StateAsync);
    }

    private static async Task<IResult> CreateAsync(CrewInput input, HttpContext http, ICrewStore store,
        IdentitySessionClient identity, TimeProvider clock, CancellationToken ct)
    {
        if (input.Revision != 0) return Results.BadRequest(new { message = "La revisión inicial debe ser cero." });
        if (await ValidateAsync(input, http, identity, ct) is { } error) return error;
        var actor = Actor(http);
        var crew = new Crew(Guid.NewGuid(), actor.MunicipalityId, input.Name!, input.LeaderId, input.MemberIds!, actor.Id, clock.GetUtcNow());
        store.Add(crew);
        await store.SaveAsync(ct);
        return Results.Created($"/api/incidents/municipalities/{actor.MunicipalityId:D}/crews/{crew.Id:D}", CrewView.From(crew));
    }

    private static async Task<IResult> EditAsync(Guid id, CrewInput input, HttpContext http, ICrewStore store,
        IdentitySessionClient identity, TimeProvider clock, CancellationToken ct)
    {
        var actor = Actor(http);
        var crew = await store.LoadAsync(actor.MunicipalityId, id, ct);
        if (crew is null) return Missing();
        if (crew.Revision != input.Revision) return Conflict();
        if (await ValidateAsync(input, http, identity, ct) is { } error) return error;
        crew.Edit(input.Name!, input.LeaderId, input.MemberIds!, actor.Id, clock.GetUtcNow());
        await store.SaveAsync(ct);
        return Results.Ok(CrewView.From(crew));
    }

    private static async Task<IResult> StateAsync(Guid id, CrewStateInput input, HttpContext http, ICrewStore store,
        IdentitySessionClient identity, TimeProvider clock, CancellationToken ct)
    {
        if (!input.IsActive.HasValue) return Results.ValidationProblem(new Dictionary<string, string[]> { ["isActive"] = ["Indica el estado de la cuadrilla."] });
        var actor = Actor(http);
        var crew = await store.LoadAsync(actor.MunicipalityId, id, ct);
        if (crew is null) return Missing();
        if (crew.Revision != input.Revision) return Conflict();
        if (input.IsActive.Value)
        {
            var error = await ValidateWorkersAsync(crew.Members.Select(member => member.WorkerId).ToArray(), http, identity, ct);
            if (error is not null) return error;
        }
        crew.SetActive(input.IsActive.Value, actor.Id, clock.GetUtcNow());
        await store.SaveAsync(ct);
        return Results.Ok(CrewView.From(crew));
    }

    private static async Task<IResult?> ValidateAsync(CrewInput input, HttpContext http, IdentitySessionClient identity, CancellationToken ct)
    {
        if (!Crew.Valid(input.Name, input.LeaderId, input.MemberIds))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["crew"] = ["Escribe un nombre de hasta 80 caracteres y selecciona entre 1 y 100 integrantes únicos, incluido el responsable."] });
        return await ValidateWorkersAsync(input.MemberIds!, http, identity, ct);
    }

    private static async Task<IResult?> ValidateWorkersAsync(Guid[] ids, HttpContext http, IdentitySessionClient identity, CancellationToken ct)
    {
        var (outcome, eligible) = await identity.VerifyWorkersAsync(http.Request.Headers.Authorization.ToString(), Actor(http).MunicipalityId, ids, ct);
        if (outcome != SessionOutcome.Authenticated) return Rejected(http, outcome);
        return eligible ? null : Results.Problem(statusCode: 422, title: "Todos los integrantes deben ser trabajadores activos de este municipio.");
    }

    private static IResult Missing() => Results.Problem(statusCode: 404, title: "Cuadrilla no encontrada.");
    private static IResult Conflict() => Results.Problem(statusCode: 409, title: "La cuadrilla cambió. Actualiza la lista.");
}
