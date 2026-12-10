using System.Text;
using Microsoft.AspNetCore.Http;
using UrbanGo.Incident.Api.Management;
using UrbanGo.Incident.Application.Reports;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class RoutePointTerritoryTests
{
    [Theory]
    [InlineData(TerritoryOutcome.Inside, 422)]
    [InlineData(TerritoryOutcome.Unavailable, 503)]
    public async Task Rejects_an_outside_or_unverifiable_destination_before_calling_the_router(
        TerritoryOutcome outcome, int expectedStatus)
    {
        var municipality = Guid.NewGuid();
        var context = new DefaultHttpContext();
        context.Features.Set(new MunicipalActor(Guid.NewGuid(), municipality, "municipal"));
        context.Request.ContentType = "application/json";
        context.Request.Body = new MemoryStream(Encoding.UTF8.GetBytes("""
            {"start":{"latitude":19.53,"longitude":-96.92},"end":{"latitude":19.45,"longitude":-96.96},
             "orderIds":["a1ddaadf-be51-4d20-89b1-1259f8ad6f3a"],"criterion":"efficient","fixedOrder":false}
            """));
        var territory = new Territory(municipality, outcome);
        var result = await RoutePlanningEndpoint.PreviewAsync(context, null!, territory, default);
        Assert.Equal(expectedStatus, Assert.IsAssignableFrom<IStatusCodeHttpResult>(result).StatusCode);
        Assert.Equal(2, territory.Calls);
    }

    private sealed class Territory(Guid municipality, TerritoryOutcome outcome) : ITerritoryValidator
    {
        public int Calls { get; private set; }
        public Task<TerritoryValidation> ValidateAsync(double latitude, double longitude, CancellationToken cancellationToken)
        {
            Calls++;
            return Task.FromResult(Calls == 1
                ? new TerritoryValidation(TerritoryOutcome.Inside, municipality)
                : new TerritoryValidation(outcome, Guid.NewGuid()));
        }
    }
}
