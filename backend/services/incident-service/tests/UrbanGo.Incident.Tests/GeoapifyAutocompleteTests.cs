using System.Net;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Configuration;
using UrbanGo.Incident.Api.Integrations;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class GeoapifyAutocompleteTests
{
    [Fact]
    public async Task Sends_an_encoded_user_query_with_local_bias_and_returns_only_valid_mexican_addresses()
    {
        using var search = Create(request =>
        {
            var url = request.RequestUri!;
            var parameters = QueryHelpers.ParseQuery(url.Query);
            Assert.Equal("https://api.geoapify.com/v1/geocode/autocomplete", url.GetLeftPart(UriPartial.Path));
            Assert.Equal("Parque Juárez, Xalapa & Centro", parameters["text"].ToString());
            Assert.Equal("countrycode:mx", parameters["filter"].ToString());
            Assert.Equal("proximity:-96.946,19.485", parameters["bias"].ToString());
            Assert.Equal("5", parameters["limit"].ToString());
            return new(HttpStatusCode.OK)
            {
                Content = new StringContent("""
                    {"results":[
                        {"name":"Parque Juárez","formatted":"Parque Juárez, Xalapa","country_code":"mx","lat":19.53,"lon":-96.92},
                        {"formatted":"Otro país","country_code":"us","lat":20,"lon":-96},
                        {"formatted":"Coordenadas inválidas","country_code":"mx","lat":"incorrecto","lon":-96}
                    ]}
                    """),
            };
        });
        var result = await search.SearchAsync("Parque Juárez, Xalapa & Centro", default);
        Assert.Equal("available", result.Status);
        var match = Assert.Single(result.Items);
        Assert.Equal("Parque Juárez", match.Name);
        Assert.Equal(19.53, match.Position.Latitude);
        Assert.Equal(-96.92, match.Position.Longitude);
    }

    [Fact]
    public async Task Honors_provider_backoff_without_making_another_request()
    {
        var calls = 0;
        using var search = Create(_ =>
        {
            calls++;
            var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests);
            response.Headers.RetryAfter = new(TimeSpan.FromMinutes(1));
            return response;
        });
        Assert.Equal("busy", (await search.SearchAsync("Centro", default)).Status);
        Assert.Equal("busy", (await search.SearchAsync("Coatepec", default)).Status);
        Assert.Equal(1, calls);
    }

    [Fact]
    public async Task Reverse_geocoding_uses_the_server_key_and_maps_only_available_address_fields()
    {
        using var geocoder = Create(request =>
        {
            var parameters = QueryHelpers.ParseQuery(request.RequestUri!.Query);
            Assert.Equal("https://api.geoapify.com/v1/geocode/reverse", request.RequestUri.GetLeftPart(UriPartial.Path));
            Assert.Equal("19.530000", parameters["lat"].ToString());
            Assert.Equal("-96.920000", parameters["lon"].ToString());
            Assert.Equal("json", parameters["format"].ToString());
            Assert.Equal("es", parameters["lang"].ToString());
            Assert.Equal("fixture-key", parameters["apiKey"].ToString());
            return new(HttpStatusCode.OK)
            {
                Content = new StringContent("""
                    {"results":[{"street":"Avenida Xalapa","housenumber":"17","suburb":"Macuiltépetl",
                        "neighbourhood":"Colonia alterna","district":"Distrito","postcode":"91000",
                        "city":"Xalapa","town":"Municipio alterno","state":"Veracruz","country":"Mexico"}]}
                    """),
            };
        });

        var result = await geocoder.ReverseAsync(19.53, -96.92, default);

        Assert.Equal("suggested", result.Status);
        Assert.Equal(new("Avenida Xalapa", "17", "Macuiltépetl", "91000", "Xalapa", "Veracruz"), result.Address);
    }

    [Fact]
    public async Task Reverse_geocoding_keeps_a_missing_house_number_empty_and_accepts_partial_addresses()
    {
        using var geocoder = Create(_ => new(HttpStatusCode.OK)
        {
            Content = new StringContent("""{"results":[{"street":"Calle sin número","district":"Centro","town":"Coatepec"}]}"""),
        });

        var result = await geocoder.ReverseAsync(19.45, -96.96, default);

        Assert.Equal("suggested", result.Status);
        Assert.Equal(new("Calle sin número", null, "Centro", null, "Coatepec", null), result.Address);
    }

    [Fact]
    public async Task Reverse_geocoding_without_a_match_or_provider_availability_keeps_manual_entry_available()
    {
        using var noMatch = Create(_ => new(HttpStatusCode.OK)
        {
            Content = new StringContent("""{"results":[]}"""),
        });
        using var unavailable = Create(_ => new(HttpStatusCode.ServiceUnavailable));
        using var notConfigured = Create(_ => throw new InvalidOperationException("Unexpected request"), null);

        Assert.Equal(new AddressSuggestion("no_address"), await noMatch.ReverseAsync(19.53, -96.92, default));
        Assert.Equal(new AddressSuggestion("unavailable"), await unavailable.ReverseAsync(19.53, -96.92, default));
        Assert.Equal(new AddressSuggestion("not_configured"), await notConfigured.ReverseAsync(19.53, -96.92, default));
    }

    [Fact]
    public async Task Missing_key_and_provider_errors_leave_the_map_available()
    {
        using var disabled = Create(_ => throw new InvalidOperationException("Unexpected request"), null);
        Assert.Equal("not_configured", (await disabled.SearchAsync("Xalapa", default)).Status);
        using var failed = Create(_ => new(HttpStatusCode.ServiceUnavailable));
        Assert.Equal("unavailable", (await failed.SearchAsync("Xalapa", default)).Status);
    }

    private static GeoapifyAutocomplete Create(Func<HttpRequestMessage, HttpResponseMessage> respond, string? key = "fixture-key") =>
        new(new Factory(respond), TimeProvider.System,
            new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["GEOAPIFY_API_KEY"] = key }).Build());

    private sealed class Factory(Func<HttpRequestMessage, HttpResponseMessage> respond) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(new Handler(respond));
    }

    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(respond(request));
    }
}
