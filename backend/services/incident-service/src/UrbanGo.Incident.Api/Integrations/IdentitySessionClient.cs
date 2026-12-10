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
        var (outcome, profile) = await ReadAsync<ActorProfile>("/me", authorization, cancellationToken);
        if (outcome != SessionOutcome.Authenticated) return new(outcome);
        return profile switch
        {
            { Id: var id, EmailVerified: true } when id != Guid.Empty => new(SessionOutcome.Authenticated, id),
            { Id: var id, EmailVerified: false } when id != Guid.Empty => new(SessionOutcome.Forbidden),
            _ => new(SessionOutcome.Unavailable)
        };
    }

    public async Task<SessionOutcome> VerifyRoleAsync(string authorization, Guid municipality, string role, CancellationToken ct)
    {
        var (outcome, access) = await ReadAsync<MunicipalAccess>($"/municipalities/{municipality:D}/access", authorization, ct);
        if (outcome != SessionOutcome.Authenticated) return outcome;
        if (access?.MunicipalityId != municipality || access.Roles is null) return SessionOutcome.Unavailable;
        return access.Roles.Any(row => row?.MunicipalityId == municipality && row.Role == role)
            ? SessionOutcome.Authenticated : SessionOutcome.Forbidden;
    }

    public async Task<(SessionOutcome Outcome, bool Eligible)> VerifyWorkerAsync(string authorization, Guid municipality,
        Guid worker, CancellationToken ct)
    {
        return await VerifyWorkersAsync(authorization, municipality, [worker], ct);
    }

    public async Task<(SessionOutcome Outcome, bool Eligible)> VerifyWorkersAsync(string authorization, Guid municipality,
        IReadOnlyCollection<Guid> workers, CancellationToken ct)
    {
        var (outcome, staff) = await ReadAsync<StaffMember[]>($"/municipalities/{municipality:D}/staff", authorization, ct);
        if (outcome != SessionOutcome.Authenticated) return (outcome, false);
        if (staff is null) return (SessionOutcome.Unavailable, false);
        var active = staff.Where(row => row is { Role: "worker", IsSuspended: false }).Select(row => row.UserId).ToHashSet();
        return (SessionOutcome.Authenticated, workers.All(active.Contains));
    }

    public async Task<(SessionOutcome Outcome, StaffMember[] Staff)> ReadStaffAsync(string authorization, Guid municipality,
        CancellationToken ct)
    {
        var (outcome, staff) = await ReadAsync<StaffMember[]>($"/municipalities/{municipality:D}/staff", authorization, ct);
        return outcome == SessionOutcome.Authenticated && staff is null
            ? (SessionOutcome.Unavailable, [])
            : (outcome, staff ?? []);
    }

    private async Task<(SessionOutcome, T?)> ReadAsync<T>(string path, string authorization, CancellationToken ct) where T : class
    {
        if (!AuthenticationHeaderValue.TryParse(authorization, out var bearer) ||
            !string.Equals(bearer.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase) ||
            string.IsNullOrWhiteSpace(bearer.Parameter))
            return (SessionOutcome.Unauthorized, null);

        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.Authorization = bearer;
        try
        {
            using var response = await http.SendAsync(request, ct);
            return response.StatusCode switch
            {
                HttpStatusCode.OK => (SessionOutcome.Authenticated, await response.Content.ReadFromJsonAsync<T>(ct)),
                HttpStatusCode.Unauthorized => (SessionOutcome.Unauthorized, null),
                HttpStatusCode.Forbidden => (SessionOutcome.Forbidden, null),
                _ => (SessionOutcome.Unavailable, null)
            };
        }
        catch (HttpRequestException) { return (SessionOutcome.Unavailable, null); }
        catch (JsonException) { return (SessionOutcome.Unavailable, null); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return (SessionOutcome.Unavailable, null); }
    }

    private sealed record ActorProfile(Guid Id, bool EmailVerified);
    private sealed record MunicipalAccess(Guid MunicipalityId, MunicipalRole[] Roles);
    private sealed record MunicipalRole(Guid MunicipalityId, string Role);
    internal sealed record StaffMember(Guid UserId, string Role, bool IsSuspended = false, string? Name = null, string? Surname = null)
    {
        public string DisplayName => string.Join(" ", new[] { Name, Surname }.Where(value => !string.IsNullOrWhiteSpace(value)));
    }
}
