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
