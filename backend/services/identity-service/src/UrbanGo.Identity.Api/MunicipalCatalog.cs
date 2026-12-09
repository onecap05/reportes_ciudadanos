using System.Net;

namespace UrbanGo.Identity.Api;

internal sealed record CatalogMunicipality(Guid Id, string Name, string StateCode, string MunicipalityCode, bool IsActive);

internal sealed class MunicipalCatalog(HttpClient http)
{
    public async Task<CatalogMunicipality[]> List(CancellationToken ct) =>
        await http.GetFromJsonAsync<CatalogMunicipality[]>("/municipalities?includeInactive=true", ct)
            ?? throw new HttpRequestException("Catálogo municipal no disponible.");

    public async Task<bool> IsActive(Guid id, CancellationToken ct)
    {
        using var response = await http.GetAsync($"/municipalities/{id:D}", ct);
        if (response.StatusCode == HttpStatusCode.NotFound) return false;
        response.EnsureSuccessStatusCode();
        var item = await response.Content.ReadFromJsonAsync<CatalogMunicipality>(ct);
        return item?.Id == id && item.IsActive;
    }

    public async Task<int> Change(Guid id, bool active, string authorization, string correlation, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Put, $"/internal/administration/municipalities/{id:D}/active")
        {
            Content = JsonContent.Create(new { active })
        };
        request.Headers.Add("Authorization", authorization);
        request.Headers.Add("X-Correlation-Id", correlation);
        try
        {
            using var response = await http.SendAsync(request, ct);
            return (int)response.StatusCode is 204 or 401 or 403 or 404 or 409 ? (int)response.StatusCode : 503;
        }
        catch (HttpRequestException) { return 503; }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return 503; }
    }
}
