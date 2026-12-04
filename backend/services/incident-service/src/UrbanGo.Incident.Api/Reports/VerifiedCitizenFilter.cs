using UrbanGo.Incident.Api.Integrations;

namespace UrbanGo.Incident.Api.Reports;

internal sealed record VerifiedCitizen(Guid Id);

internal sealed class VerifiedCitizenFilter(IdentitySessionClient identity) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var http = context.HttpContext;
        http.Response.Headers.CacheControl = "no-store";
        var session = await identity.VerifyAsync(http.Request.Headers.Authorization.ToString(), http.RequestAborted);
        switch (session.Outcome)
        {
            case SessionOutcome.Authenticated:
                http.Features.Set(new VerifiedCitizen(session.CitizenId));
                return await next(context);
            case SessionOutcome.Unauthorized:
                http.Response.Headers.WWWAuthenticate = "Bearer";
                return Results.Problem(statusCode: 401, title: "Se requiere una sesión válida.");
            case SessionOutcome.Forbidden:
                return Results.Problem(statusCode: 403, title: "Se requiere una cuenta activa y con correo verificado.");
            default:
                return Results.Problem(statusCode: 503, title: "Identity no está disponible para verificar la sesión.");
        }
    }
}
