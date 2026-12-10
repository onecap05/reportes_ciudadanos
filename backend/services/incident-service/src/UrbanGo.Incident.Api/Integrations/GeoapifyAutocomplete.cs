using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using UrbanGo.Incident.Application.Management;

namespace UrbanGo.Incident.Api.Integrations;

internal sealed record AddressMatch(string Label, RoutePoint Position, string? Name);
internal sealed record AddressSearch(string Status, IReadOnlyList<AddressMatch> Items);

internal sealed class GeoapifyAutocomplete(IHttpClientFactory clients, TimeProvider clock, IConfiguration configuration)
    : IDisposable
{
    public const string ClientName = "geoapify-autocomplete";
    private const string Endpoint = "https://api.geoapify.com/v1/geocode/autocomplete";
    private readonly string? key = configuration["GEOAPIFY_API_KEY"]?.Trim();
    private readonly SemaphoreSlim outbound = new(1);
    private DateTimeOffset retryAt;
    public bool IsConfigured => !string.IsNullOrEmpty(key);

    public async Task<AddressSearch> SearchAsync(string text, CancellationToken ct)
    {
        if (!IsConfigured) return new("not_configured", []);
        if (!await outbound.WaitAsync(0, ct)) return new("busy", []);
        try
        {
            if (clock.GetUtcNow() < retryAt) return new("busy", []);
            var url = QueryHelpers.AddQueryString(Endpoint, new Dictionary<string, string?>
            {
                ["text"] = text, ["apiKey"] = key, ["format"] = "json", ["lang"] = "es",
                ["limit"] = "5", ["filter"] = "countrycode:mx", ["bias"] = "proximity:-96.946,19.485",
            });
            using var http = clients.CreateClient(ClientName);
            using var response = await http.GetAsync(url, ct);
            if (response.StatusCode == HttpStatusCode.TooManyRequests)
            {
                var now = clock.GetUtcNow();
                var retry = response.Headers.RetryAfter;
                retryAt = retry?.Date is { } date && date > now ? date
                    : now + (retry?.Delta ?? TimeSpan.FromSeconds(10));
                return new("busy", []);
            }
            if (!response.IsSuccessStatusCode) return new("unavailable", []);
            using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            if (document.RootElement.ValueKind != JsonValueKind.Object ||
                !document.RootElement.TryGetProperty("results", out var results) || results.ValueKind != JsonValueKind.Array)
                return new("unavailable", []);
            var matches = new List<AddressMatch>();
            foreach (var row in results.EnumerateArray().Take(5))
            {
                if (row.ValueKind != JsonValueKind.Object || Read(row, "country_code") != "mx" ||
                    Read(row, "formatted") is not { } label ||
                    !ReadCoordinate(row, "lat", out var latitude) || !ReadCoordinate(row, "lon", out var longitude)) continue;
                var point = new RoutePoint(latitude, longitude);
                if (point.IsValid()) matches.Add(new(label, point, Read(row, "name") ?? Read(row, "address_line1")));
            }
            return new("available", matches);
        }
        catch (Exception error) when (!ct.IsCancellationRequested &&
            error is HttpRequestException or OperationCanceledException or JsonException or IOException)
        {
            return new("unavailable", []);
        }
        finally { outbound.Release(); }
    }

    private static string? Read(JsonElement row, string name) =>
        row.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String &&
        value.GetString()?.Trim() is { Length: > 0 and <= 300 } text ? text : null;

    private static bool ReadCoordinate(JsonElement row, string name, out double number)
    {
        number = 0;
        return row.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out number);
    }

    public void Dispose() => outbound.Dispose();
}
