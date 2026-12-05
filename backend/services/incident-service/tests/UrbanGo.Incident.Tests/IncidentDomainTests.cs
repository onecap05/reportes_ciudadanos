using UrbanGo.Incident.Application.Categories;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;
using Xunit;

namespace UrbanGo.Incident.Tests;

public sealed class IncidentDomainTests
{
    internal static readonly DateTimeOffset CreatedAt = new(2026, 12, 3, 10, 0, 0, TimeSpan.FromHours(-6));

    internal static IncidentAggregate CreateIncident() =>
        new(Guid.NewGuid(), Guid.NewGuid(), IncidentCategory.Pothole, 19.53, -96.92, CreatedAt);

    [Fact]
    public void Preserves_each_report_and_advances_revision_without_moving_update_time_backwards()
    {
        var incident = CreateIncident();
        var firstAuthor = Guid.NewGuid();
        var secondAuthor = Guid.NewGuid();
        var firstId = Guid.NewGuid();

        Assert.Equal(IncidentStatus.Pending, incident.Status);
        Assert.Equal(1L, incident.Revision);
        var first = incident.AddReport(firstId, "F-1", firstAuthor, "Bache", "  Descripción original  ", CreatedAt.AddMinutes(3));
        var second = incident.AddReport(Guid.NewGuid(), "F-2", secondAuthor, "Daño vial", "Otro reporte", CreatedAt.AddMinutes(2));

        Assert.Equal([first, second], incident.Reports);
        Assert.Equal(firstId, first.Id);
        Assert.Equal(firstAuthor, first.CitizenId);
        Assert.Equal(secondAuthor, second.CitizenId);
        Assert.Equal(incident.Id, second.IncidentId);
        Assert.Equal("  Descripción original  ", first.Description);
        Assert.Equal(CreatedAt.ToUniversalTime(), incident.CreatedAt);
        Assert.Equal(TimeSpan.Zero, incident.CreatedAt.Offset);
        Assert.Equal(TimeSpan.Zero, first.CreatedAt.Offset);
        Assert.Equal(first.CreatedAt, incident.UpdatedAt);
        Assert.Equal(3L, incident.Revision);
    }

    [Theory]
    [InlineData(double.NaN, 0)]
    [InlineData(0, double.PositiveInfinity)]
    [InlineData(-91, 0)]
    [InlineData(0, 181)]
    public void Rejects_invalid_coordinates(double latitude, double longitude)
    {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            new IncidentAggregate(Guid.NewGuid(), Guid.NewGuid(), IncidentCategory.Pothole, latitude, longitude, CreatedAt));
    }

    [Fact]
    public void Requires_incident_ids_category_and_date()
    {
        Assert.Throws<ArgumentException>("id", () => new IncidentAggregate(Guid.Empty, Guid.NewGuid(), IncidentCategory.Pothole, 0, 0, CreatedAt));
        Assert.Throws<ArgumentException>("municipalityId", () => new IncidentAggregate(Guid.NewGuid(), Guid.Empty, IncidentCategory.Pothole, 0, 0, CreatedAt));
        Assert.Throws<ArgumentException>("categoryCode", () => new IncidentAggregate(Guid.NewGuid(), Guid.NewGuid(), "unknown", 0, 0, CreatedAt));
        Assert.Throws<ArgumentException>("createdAt", () => new IncidentAggregate(Guid.NewGuid(), Guid.NewGuid(), IncidentCategory.Pothole, 0, 0, default));
        _ = new IncidentAggregate(Guid.NewGuid(), Guid.NewGuid(), IncidentCategory.Other, 90, -180, CreatedAt);
    }

    [Fact]
    public void Requires_report_ids_folio_text_and_date_without_changing_the_incident_on_failure()
    {
        var incident = CreateIncident();
        var id = Guid.NewGuid();
        var author = Guid.NewGuid();
        Assert.Throws<ArgumentException>("id", () => incident.AddReport(Guid.Empty, "F-1", author, "Bache", "Descripción", CreatedAt));
        Assert.Throws<ArgumentException>("citizenId", () => incident.AddReport(id, "F-1", Guid.Empty, "Bache", "Descripción", CreatedAt));
        Assert.Throws<ArgumentException>("folio", () => incident.AddReport(id, "   ", author, "Bache", "Descripción", CreatedAt));
        Assert.Throws<ArgumentException>("title", () => incident.AddReport(id, "F-1", author, "", "Descripción", CreatedAt));
        Assert.Throws<ArgumentException>("description", () => incident.AddReport(id, "F-1", author, "Bache", "", CreatedAt));
        Assert.Throws<ArgumentException>("createdAt", () => incident.AddReport(id, "F-1", author, "Bache", "Descripción", default));
        Assert.Empty(incident.Reports);
        Assert.Equal(1L, incident.Revision);

        incident.AddReport(id, "F-1", author, "Bache", "Descripción", CreatedAt);
        Assert.Throws<ArgumentException>("id", () => incident.AddReport(id, "F-2", author, "Otro", "Descripción", CreatedAt));
        Assert.Single(incident.Reports);
        Assert.Equal(2L, incident.Revision);
    }

    [Fact]
    public void History_preserves_actor_and_timestamp_and_requires_a_distinct_known_status()
    {
        var incidentId = Guid.NewGuid();
        var id = Guid.NewGuid();
        var actorId = Guid.NewGuid();
        var entry = new IncidentStatusHistory(id, incidentId, IncidentStatus.Pending, IncidentStatus.InReview,
            actorId, CreatedAt, "Observación");
        Assert.Equal(id, entry.Id);
        Assert.Equal(incidentId, entry.IncidentId);
        Assert.Equal(actorId, entry.ActorId);
        Assert.Equal("Observación", entry.Observation);
        Assert.Equal(TimeSpan.Zero, entry.OccurredAt.Offset);
        Assert.Throws<ArgumentOutOfRangeException>(() => new IncidentStatusHistory(id, incidentId,
            (IncidentStatus)999, IncidentStatus.InReview, actorId, CreatedAt));
        Assert.Throws<ArgumentOutOfRangeException>(() => new IncidentStatusHistory(id, incidentId,
            IncidentStatus.Pending, (IncidentStatus)999, actorId, CreatedAt));
        Assert.Throws<ArgumentException>("newStatus", () => new IncidentStatusHistory(id, incidentId,
            IncidentStatus.Pending, IncidentStatus.Pending, null, CreatedAt));
    }

    [Fact]
    public void Existing_category_suggestions_remain_ranked_and_normalize_accents()
    {
        var suggestions = CategorySuggester.Suggest("Se fue la luz y hay un apagón");
        Assert.Equal([IncidentCategory.PowerOutage, IncidentCategory.StreetLighting], suggestions.Select(s => s.Code));
        Assert.Equal(13, suggestions[0].Score);
        Assert.Contains("apagon", suggestions[0].MatchedTerms);
        Assert.Empty(CategorySuggester.Suggest("   "));
    }
}
