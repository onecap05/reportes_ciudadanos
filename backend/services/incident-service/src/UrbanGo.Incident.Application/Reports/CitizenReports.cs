using UrbanGo.Incident.Application.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Application.Reports;

public sealed record ReportRegistration(CitizenReport? Report = null, Dictionary<string, string[]>? Errors = null,
    TerritoryValidation? Rejection = null);

public sealed record CitizenReportPage(IReadOnlyList<CitizenReport> Items, int? NextOffset);

public sealed class CitizenReports(ITerritoryValidator territory, IReportRepository reports,
    IIncidentRepository incidents, TimeProvider clock)
{
    public const int DefaultLimit = 20;
    public const int MaxLimit = 100;
    public const int MaxOffset = 100_000;

    public async Task<ReportRegistration> RegisterAsync(Guid citizenId, ReportInput input, CancellationToken cancellationToken)
    {
        if (citizenId == Guid.Empty)
            throw new ArgumentException("Se requiere el UUID verificado del ciudadano.", nameof(citizenId));

        var errors = input.Validate();
        if (errors.Count != 0)
            return new(Errors: errors);

        var location = await territory.ValidateAsync(input.Latitude!.Value, input.Longitude!.Value, cancellationToken);
        if (!location.IsAccepted)
            return new(Rejection: location);

        var nextNumber = await reports.NextFolioNumberAsync(cancellationToken);
        var utcNow = clock.GetUtcNow();
        // PostgreSQL stores microseconds. Return the same timestamp on creation and subsequent reads.
        var now = utcNow.AddTicks(-(utcNow.Ticks % TimeSpan.TicksPerMicrosecond));
        var folio = FormattableString.Invariant($"RPT-{now:yyyy}-{nextNumber:D8}");
        var incident = new IncidentAggregate(Guid.NewGuid(), location.MunicipalityId!.Value, input.CategoryCode!,
            input.Latitude.Value, input.Longitude.Value, now);
        var report = incident.AddReport(Guid.NewGuid(), folio, citizenId, input.Title!, input.Description!, now);

        incidents.Add(incident);
        // EF commits the aggregate and its report in one SaveChanges transaction.
        await incidents.SaveChangesAsync(cancellationToken);
        return new(Report: CitizenReport.From(report, incident));
    }

    public async Task<CitizenReportPage> ListAsync(Guid citizenId, int offset, int limit, CancellationToken cancellationToken)
    {
        var items = await reports.ListAsync(citizenId, offset, limit + 1, cancellationToken);
        var nextOffset = offset + limit;
        return items.Count > limit
            ? new(items.Take(limit).ToArray(), nextOffset <= MaxOffset ? nextOffset : null)
            : new(items, null);
    }

    public Task<CitizenReport?> FindAsync(Guid citizenId, Guid reportId, CancellationToken cancellationToken) =>
        reports.FindAsync(citizenId, reportId, cancellationToken);
}
