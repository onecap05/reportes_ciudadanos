using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace UrbanGo.Incident.Api.Integrations;

internal enum SessionOutcome { Authenticated, Unauthorized, Forbidden, Unavailable }
internal sealed record CitizenSession(SessionOutcome Outcome, Guid CitizenId = default);

internal sealed class IdentitySessionClient(HttpClient http)
{
    public async Task<CitizenSession> VerifyAsync(string authorization, CancellationToken cancellationToken)
    {
        if (!AuthenticationHeaderValue.TryParse(authorization, out var bearer) ||
            !string.Equals(bearer.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase) ||
            string.IsNullOrWhiteSpace(bearer.Parameter))
            return new(SessionOutcome.Unauthorized);

        using var request = new HttpRequestMessage(HttpMethod.Get, "/me");
        request.Headers.Authorization = bearer;

        try
        {
            using var response = await http.SendAsync(request, cancellationToken);
            if (response.StatusCode == HttpStatusCode.Unauthorized)
                return new(SessionOutcome.Unauthorized);
            if (response.StatusCode == HttpStatusCode.Forbidden)
                return new(SessionOutcome.Forbidden);
            if (response.StatusCode != HttpStatusCode.OK)
                return new(SessionOutcome.Unavailable);

            var profile = await response.Content.ReadFromJsonAsync<ActorProfile>(cancellationToken);
            return profile switch
            {
                { Id: var id, EmailVerified: true } when id != Guid.Empty => new(SessionOutcome.Authenticated, id),
                { Id: var id, EmailVerified: false } when id != Guid.Empty => new(SessionOutcome.Forbidden),
                _ => new(SessionOutcome.Unavailable)
            };
        }
        catch (HttpRequestException) { return new(SessionOutcome.Unavailable); }
        catch (JsonException) { return new(SessionOutcome.Unavailable); }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return new(SessionOutcome.Unavailable);
        }
    }

    private sealed record ActorProfile(Guid Id, bool EmailVerified);
}
