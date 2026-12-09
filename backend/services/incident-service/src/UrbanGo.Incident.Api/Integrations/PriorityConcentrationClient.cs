using System.Globalization;
using System.Net;
using System.Text.Json;
using UrbanGo.Incident.Application.Management;

namespace UrbanGo.Incident.Api.Integrations;

internal sealed class PriorityConcentrationClient(HttpClient http, IConfiguration configuration) : IPriorityConcentration
{
    private const int MaximumMembers = 3000;

    public async Task<ConcentrationSnapshot> ReadAsync(Guid municipalityId, DateTimeOffset asOf, CancellationToken ct)
    {
        var token = configuration["Geospatial:InternalToken"];
        if (string.IsNullOrWhiteSpace(token)) return ConcentrationSnapshot.Missing("unavailable");

        var timestamp = Uri.EscapeDataString(asOf.ToString("O", CultureInfo.InvariantCulture));
        using var request = new HttpRequestMessage(HttpMethod.Get,
            $"/internal/priority/concentration?municipalityId={municipalityId:D}&to={timestamp}");
        request.Headers.TryAddWithoutValidation(GeospatialDuplicateClient.CredentialHeader, token);
        try
        {
            using var response = await http.SendAsync(request, ct);
            if (response.StatusCode == HttpStatusCode.UnprocessableEntity)
                return ConcentrationSnapshot.Missing("input_limit");
            if (response.StatusCode == HttpStatusCode.NotFound)
                return ConcentrationSnapshot.Missing("municipality_unavailable");
            if (!response.IsSuccessStatusCode) return ConcentrationSnapshot.Missing("unavailable");
            var body = await response.Content.ReadFromJsonAsync<SpatialResponse>(ct);
            return Parse(body, municipalityId, asOf);
        }
        catch (HttpRequestException) { return ConcentrationSnapshot.Missing("unavailable"); }
        catch (JsonException) { return ConcentrationSnapshot.Missing("invalid_response"); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return ConcentrationSnapshot.Missing("unavailable");
        }
    }

    private static ConcentrationSnapshot Parse(SpatialResponse? body, Guid municipalityId, DateTimeOffset asOf)
    {
        var invalid = ConcentrationSnapshot.Missing("invalid_response");
        if (body?.Clusters is not { } clusters || body.IsolatedIncidentIds is not { } isolated ||
            body.MunicipalityId != municipalityId || body.To != asOf || body.From >= body.To ||
            body.From < DateTimeOffset.UnixEpoch || body.To - body.From > TimeSpan.FromDays(90) ||
            !double.IsFinite(body.EpsMeters) || body.EpsMeters is < 5 or > 1000 || body.MinPoints is < 2 or > 30 ||
            clusters.Length > MaximumMembers || isolated.Length > MaximumMembers)
            return invalid;

        var members = new Dictionary<Guid, IncidentConcentration>();
        foreach (var id in isolated)
            if (id == Guid.Empty || !members.TryAdd(id, new(id, null, "isolated", null))) return invalid;

        var clusterIds = new HashSet<int>();
        foreach (var cluster in clusters)
        {
            if (cluster?.IncidentIds is not { } ids || cluster.IncidentCount != ids.Length || ids.Length == 0 ||
                ids.Length > MaximumMembers - members.Count || cluster.ClusterId < 0 || !clusterIds.Add(cluster.ClusterId) ||
                cluster.Level is not ("none" or "low" or "medium" or "high"))
                return invalid;
            foreach (var id in ids)
                if (id == Guid.Empty || !members.TryAdd(id, new(id, cluster.ClusterId, cluster.Level, cluster.IncidentCount)))
                    return invalid;
        }

        return new("available", body.From, body.To, body.EpsMeters, body.MinPoints, members.Values.ToArray());
    }

    private sealed record SpatialResponse(Guid MunicipalityId, DateTimeOffset From, DateTimeOffset To,
        double EpsMeters, int MinPoints, Guid[]? IsolatedIncidentIds, Cluster?[]? Clusters);
    private sealed record Cluster(int ClusterId, int IncidentCount, Guid[]? IncidentIds, string? Level);
}
