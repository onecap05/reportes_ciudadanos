using UrbanGo.Geospatial.Application.Municipalities;

namespace UrbanGo.Geospatial.Api;

internal static class MunicipalityActivation
{
    internal sealed record Input(bool? Active);

    internal static async Task<IResult> Change(Guid id, Input input, HttpContext context,
        MunicipalityQueries queries, MunicipalityAdministration administration, IHttpClientFactory clients, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";
        var authorization = context.Request.Headers.Authorization.ToString();
        if (!authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) return Results.Unauthorized();
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, "/admin/access");
            request.Headers.Add("Authorization", authorization);
            using var response = await clients.CreateClient("identity-administration").SendAsync(request, ct);
            if ((int)response.StatusCode != 204)
                return Results.StatusCode((int)response.StatusCode is 401 or 403 ? (int)response.StatusCode : 503);
        }
        catch (HttpRequestException) { return Results.StatusCode(503); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return Results.StatusCode(503); }

        if (input.Active is not bool active) return Results.BadRequest();
        var item = await queries.GetBoundaryAsync(id, ct);
        if (item is null) return Results.NotFound();
        if (active && (item.Geometry.IsEmpty || !item.Geometry.IsValid || item.Geometry.SRID != 4326))
            return Results.Conflict();
        return await administration.SetActiveAsync(item.Municipality.StateCode + item.Municipality.MunicipalityCode, active, ct)
            ? Results.NoContent() : Results.NotFound();
    }
}
