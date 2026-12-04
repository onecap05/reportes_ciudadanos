using UrbanGo.Incident.Api.Integrations;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Api.Management;

internal sealed record MunicipalActor(Guid Id, Guid MunicipalityId, string Role)
{
    public WorkScope WorkScope => new(MunicipalityId, Role == "worker" ? Id : null);
}

internal static class MunicipalAuthorization
{
    public static async ValueTask<object?> AuthorizeAsync(EndpointFilterInvocationContext context,
        EndpointFilterDelegate next, string role)
    {
        var http = context.HttpContext;
        http.Response.Headers.CacheControl = "no-store";
        var identity = http.RequestServices.GetRequiredService<IdentitySessionClient>();
        var authorization = http.Request.Headers.Authorization.ToString();
        var session = await identity.VerifyAsync(authorization, http.RequestAborted);
        if (session.Outcome != SessionOutcome.Authenticated) return Rejected(http, session.Outcome);

        if (!Guid.TryParse(http.Request.RouteValues["municipalityId"]?.ToString(), out var municipality) || municipality == Guid.Empty)
            return Results.Problem(statusCode: 400, title: "El municipio debe ser un UUID no vacío.");
        var access = await identity.VerifyRoleAsync(authorization, municipality, role, http.RequestAborted);
        if (access != SessionOutcome.Authenticated) return Rejected(http, access);

        http.Features.Set(new MunicipalActor(session.CitizenId, municipality, role));
        try { return await next(context); }
        catch (WorkflowConflict error) { return Results.Problem(statusCode: 409, title: error.Message); }
    }

    public static MunicipalActor Actor(HttpContext context) => context.Features.Get<MunicipalActor>()!;

    public static IResult Rejected(HttpContext context, SessionOutcome outcome)
    {
        if (outcome == SessionOutcome.Unauthorized)
        {
            context.Response.Headers.WWWAuthenticate = "Bearer";
            return Results.Problem(statusCode: 401, title: "Se requiere una sesión válida.");
        }
        return outcome == SessionOutcome.Forbidden
            ? Results.Problem(statusCode: 403, title: "La cuenta no tiene autorización en este municipio.")
            : Results.Problem(statusCode: 503, title: "Identity no está disponible para verificar el acceso.");
    }
}
