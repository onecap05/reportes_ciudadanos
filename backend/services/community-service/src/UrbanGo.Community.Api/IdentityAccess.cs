using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
namespace UrbanGo.Community.Api;
public sealed record ActorProfile(Guid Id, bool EmailVerified);
public sealed record MunicipalAccess(Guid MunicipalityId, MunicipalRole[] Roles);
public sealed record MunicipalRole(Guid MunicipalityId, string Role);
public sealed class IdentityAccess(HttpClient http)
{
    private static string? Token(HttpContext ctx) => AuthenticationHeaderValue.TryParse(ctx.Request.Headers.Authorization.ToString(),out var h) && h.Scheme.Equals("Bearer",StringComparison.OrdinalIgnoreCase) ? h.Parameter : null;
    private async Task<HttpResponseMessage> SendAsync(string path,string token,CancellationToken ct)
    {
        using var request=new HttpRequestMessage(HttpMethod.Get,path);
        request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);
        return await http.SendAsync(request,ct);
    }
    public async Task<ActorProfile?> GetActorAsync(HttpContext ctx,CancellationToken ct)
    {
        var token=Token(ctx); if(string.IsNullOrWhiteSpace(token)) return null;
        using var response=await SendAsync("/me",token,ct);
        if(response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) return null;
        response.EnsureSuccessStatusCode();
        var profile=await response.Content.ReadFromJsonAsync<ActorProfile>(cancellationToken:ct);
        return profile is {EmailVerified:true} && profile.Id!=Guid.Empty ? profile : null;
    }
    public async Task<bool> IsAdminAsync(HttpContext ctx,Guid municipality,CancellationToken ct)
    {
        var token=Token(ctx); if(string.IsNullOrWhiteSpace(token)) return false;
        using var response=await SendAsync($"/municipalities/{municipality}/access",token,ct);
        if(response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) return false;
        response.EnsureSuccessStatusCode();
        var access=await response.Content.ReadFromJsonAsync<MunicipalAccess>(cancellationToken:ct);
        return access?.MunicipalityId==municipality && access.Roles.Any(r=>r.MunicipalityId==municipality && r.Role=="municipal");
    }
}
