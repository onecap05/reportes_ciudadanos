using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Api.Integrations;

internal sealed record AddressSuggestion(string Status, ReportAddress? Address = null);

internal sealed class NominatimReverseGeocoder(IHttpClientFactory clients, TimeProvider clock, IConfiguration configuration)
    : IDisposable
{
    internal const string ClientName = "report-reverse-geocoder";
    private readonly Uri? endpoint = ReadEndpoint(configuration["ReverseGeocoding:Endpoint"]);
    private readonly MemoryCache cache = new(new MemoryCacheOptions { SizeLimit = 4096 });
    private readonly SemaphoreSlim outbound = new(1);
    private long? previousRequest;

    public async Task<AddressSuggestion> FindAsync(double latitude, double longitude, CancellationToken cancellationToken)
    {
        if (endpoint is null) return new("not_configured");
        var query = FormattableString.Invariant(
            $"format=jsonv2&addressdetails=1&accept-language=es&lat={latitude:F6}&lon={longitude:F6}");
        if (cache.TryGetValue(query, out AddressSuggestion? cached)) return cached!;
        if (!await outbound.WaitAsync(0, cancellationToken)) return new("busy");
        try
        {
            if (cache.TryGetValue(query, out cached)) return cached!;
            if (previousRequest is { } last && clock.GetElapsedTime(last) < TimeSpan.FromSeconds(1))
                return new("busy");
            previousRequest = clock.GetTimestamp();
            using var http = clients.CreateClient(ClientName);
            using var response = await http.GetAsync(new UriBuilder(endpoint) { Query = query }.Uri, cancellationToken);
            if (response.StatusCode == HttpStatusCode.TooManyRequests) return new("busy");
            if (!response.IsSuccessStatusCode && response.StatusCode != HttpStatusCode.NotFound)
                return new("unavailable");
            var address = response.StatusCode == HttpStatusCode.NotFound
                ? null : await ReadAddressAsync(response.Content, cancellationToken);
            var result = new AddressSuggestion(address is null ? "no_address" : "suggested", address);
            cache.Set(query, result, new MemoryCacheEntryOptions
            {
                Size = 1, AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(24)
            });
            return result;
        }
        catch (Exception error) when (!cancellationToken.IsCancellationRequested &&
            error is HttpRequestException or OperationCanceledException or JsonException or IOException)
        {
            return new("unavailable");
        }
        finally { outbound.Release(); }
    }

    private static async Task<ReportAddress?> ReadAddressAsync(HttpContent content, CancellationToken cancellationToken)
    {
        using var document = await JsonDocument.ParseAsync(await content.ReadAsStreamAsync(cancellationToken),
            cancellationToken: cancellationToken);
        if (document.RootElement.ValueKind != JsonValueKind.Object ||
            !document.RootElement.TryGetProperty("address", out var data) || data.ValueKind != JsonValueKind.Object)
            return null;
        return new ReportAddress(
            Read(ReportAddress.NameLength, "road"),
            Read(ReportAddress.NumberLength, "house_number"),
            Read(ReportAddress.NameLength, "neighbourhood", "suburb", "quarter", "city_district"),
            Read(ReportAddress.PostalCodeLength, "postcode"),
            Read(ReportAddress.NameLength, "municipality", "county", "city", "town", "village"),
            Read(ReportAddress.NameLength, "state")).Normalize();

        string? Read(int maxLength, params string[] keys)
        {
            foreach (var key in keys)
            {
                if (!data.TryGetProperty(key, out var raw) || raw.ValueKind != JsonValueKind.String) continue;
                var value = raw.GetString()?.Trim();
                if (!string.IsNullOrEmpty(value) && value.Length <= maxLength && !value.Contains('\0')) return value;
            }
            return null;
        }
    }

    private static Uri? ReadEndpoint(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) || uri.Scheme is not ("https" or "http")
            || uri.UserInfo.Length > 0 || uri.Query.Length > 0 || uri.Fragment.Length > 0
            || uri.IdnHost.TrimEnd('.').Equals("nominatim.openstreetmap.org", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Configura el endpoint /reverse de una instancia privada de Nominatim.");
        return uri;
    }

    public void Dispose()
    {
        cache.Dispose();
        outbound.Dispose();
    }
}
