using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Api.Management;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record RouteLocationInput([property: JsonRequired] double Latitude, [property: JsonRequired] double Longitude)
{
    public RoutePoint ToPoint() => new(Latitude, Longitude);
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record RoutePreviewInput(RouteLocationInput? Start, RouteLocationInput? End, Guid[]? OrderIds, string? Criterion, bool FixedOrder);

internal static class RoutePlanningEndpoint
{
    private const long MaxBodyBytes = 8192;

    public static async Task<IResult> PreviewAsync(HttpContext http, [FromServices] WorkOrderRoutePlanner planner,
        [FromServices] ITerritoryValidator territory, CancellationToken ct)
    {
        if (http.Request.ContentLength > MaxBodyBytes) return BodyTooLarge();
        if (http.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } size)
            size.MaxRequestBodySize = MaxBodyBytes;
        if (!http.Request.HasJsonContentType())
            return Results.Problem(statusCode: 415, title: "Envía la solicitud con Content-Type application/json.");

        RoutePreviewInput? input;
        try { input = await http.Request.ReadFromJsonAsync<RoutePreviewInput>(ct); }
        catch (JsonException) { return InvalidBody(); }
        catch (Microsoft.AspNetCore.Http.BadHttpRequestException error) when (error.StatusCode == 413) { return BodyTooLarge(); }
        if (input?.Start is null || input.OrderIds is null || input.Criterion is null) return InvalidBody();

        try
        {
            var request = new PlanRoute(input.Start.ToPoint(), input.End?.ToPoint(), input.OrderIds, input.Criterion, input.FixedOrder);
            var actor = MunicipalAuthorization.Actor(http);
            if (await ValidatePointAsync(territory, actor.MunicipalityId, request.Start, "salida", ct) is { } invalidStart)
                return invalidStart;
            if (request.End is { } end &&
                await ValidatePointAsync(territory, actor.MunicipalityId, end, "destino", ct) is { } invalidEnd)
                return invalidEnd;
            var preview = await planner.PreviewAsync(actor.MunicipalityId, request, ct);
            return Results.Ok(http.RequestServices.GetRequiredService<RoutePreviewGrant>().Sign(preview, actor.Id));
        }
        catch (RoutePlanningException error)
        {
            var status = error.Reason switch
            {
                "invalid_coordinates" or "invalid_criterion" or "invalid_orders" or "stop_limit" => 400,
                "orders_not_found" => 404,
                "routing_invalid_response" => 502,
                "routing_unavailable" => 503,
                "routing_timeout" => 504,
                _ => 422
            };
            var details = new Dictionary<string, object?> { ["reason"] = error.Reason };
            if (error.ExcludedOrders is not null) details["excludedOrders"] = error.ExcludedOrders;
            return Results.Problem(statusCode: status, title: error.Message, extensions: details);
        }
    }

    private static async Task<IResult?> ValidatePointAsync(ITerritoryValidator territory, Guid municipality,
        RoutePoint point, string field, CancellationToken ct)
    {
        if (!point.IsValid())
            return Results.Problem(statusCode: 400, title: $"Las coordenadas de {field} no son válidas.",
                extensions: new Dictionary<string, object?> { ["reason"] = "invalid_coordinates" });
        var result = await territory.ValidateAsync(point.Latitude, point.Longitude, ct);
        if (result.IsAccepted && result.MunicipalityId == municipality) return null;
        var unavailable = result.Outcome == TerritoryOutcome.Unavailable;
        return Results.Problem(statusCode: unavailable ? 503 : 422,
            title: unavailable ? "No se pudo comprobar el límite municipal. Intenta nuevamente."
                : $"El punto de {field} debe estar dentro del municipio autorizado.",
            extensions: new Dictionary<string, object?> { ["reason"] = unavailable ? "territory_unavailable" : "outside_municipality" });
    }

    private static IResult InvalidBody() => Results.Problem(statusCode: 400,
        title: "Indica salida, órdenes y criterio con los campos del contrato.", extensions: new Dictionary<string, object?> { ["reason"] = "invalid_body" });
    private static IResult BodyTooLarge() => Results.Problem(statusCode: 413, title: "La solicitud supera los 8192 bytes permitidos.");
}
