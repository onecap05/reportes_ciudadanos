using System.Security.Cryptography;
using System.Text.Json;
using UrbanGo.Incident.Application.Incidents;
using UrbanGo.Incident.Application.Messaging;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Application.Reports;

public sealed record ReportRegistration(CitizenReport? Report = null, Dictionary<string, string[]>? Errors = null,
    TerritoryValidation? Rejection = null, string? Conflict = null, bool Replayed = false);

public sealed record CitizenReportPage(IReadOnlyList<CitizenReport> Items, int? NextOffset);

public sealed class CitizenReports(ITerritoryValidator territory, IReportRepository reports,
    IIncidentRepository incidents, TimeProvider clock, IncidentEvents events, DuplicateReports? duplicates = null,
    IReportSubmissionStore? submissions = null)
{
    public const int DefaultLimit = 20;
    public const int MaxLimit = 100;
    public const int MaxOffset = 100_000;

    public async Task<ReportRegistration> RegisterAsync(Guid citizenId, ReportInput input, CancellationToken cancellationToken,
        Guid? submissionId = null)
    {
        if (citizenId == Guid.Empty)
            throw new ArgumentException("Se requiere el UUID verificado del ciudadano.", nameof(citizenId));

        var errors = input.Validate();
        if (submissionId == Guid.Empty || (input.ExistingIncidentId.HasValue && submissionId is null))
            errors["idempotencyKey"] = ["Envía un UUID no vacío en Idempotency-Key para vincular un incidente."];
        if (errors.Count != 0)
            return new(Errors: errors);

        input = input with { Address = input.Address?.Normalize() };
        var fingerprint = submissionId.HasValue ? Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(input))) : null;
        if (submissionId is { } key && await submissions!.FindAsync(citizenId, key, cancellationToken) is { } previous)
            return Replay(previous, fingerprint!);

        var location = await territory.ValidateAsync(input.Latitude!.Value, input.Longitude!.Value, cancellationToken);
        if (!location.IsAccepted)
            return new(Rejection: location);

        var municipalityId = location.MunicipalityId!.Value;
        if (input.ExistingIncidentId is { } target)
        {
            var lookup = await duplicates!.FindAtAsync(new(input.CategoryCode, input.Latitude, input.Longitude),
                municipalityId, cancellationToken);
            if (lookup.Rejection is { } rejection) return new(Rejection: rejection);
            if (lookup.Unavailable) return new(Rejection: new(TerritoryOutcome.Unavailable));
            if (!lookup.Candidates.Any(candidate => candidate.IncidentId == target))
                return new(Conflict: "El incidente ya no es un candidato compatible.");
        }

        var nextNumber = await reports.NextFolioNumberAsync(cancellationToken);
        var utcNow = clock.GetUtcNow();
        // PostgreSQL stores microseconds. Return the same timestamp on creation and subsequent reads.
        var now = utcNow.AddTicks(-(utcNow.Ticks % TimeSpan.TicksPerMicrosecond));
        var folio = FormattableString.Invariant($"RPT-{now:yyyy}-{nextNumber:D8}");
        for (var attempt = 0; attempt < 3; attempt++)
        {
            IncidentAggregate incident;
            if (input.ExistingIncidentId is { } existingId)
            {
                var existing = await incidents.FindAsync(existingId, cancellationToken);
                if (existing is null || !existing.CanLinkReport(municipalityId, input.CategoryCode!))
                    return new(Conflict: "El incidente ya no es un candidato compatible.");
                incident = existing;
            }
            else
            {
                incident = new IncidentAggregate(Guid.NewGuid(), municipalityId, input.CategoryCode!,
                    input.Latitude.Value, input.Longitude.Value, now);
                incidents.Add(incident);
            }

            var report = incident.AddReport(Guid.NewGuid(), folio, citizenId, input.Title!, input.Description!, now,
                submissionId, fingerprint, input.Latitude, input.Longitude, input.Address);
            events.ReportAdded(incident, created: input.ExistingIncidentId is null);
            if (submissionId is not { } retryKey)
            {
                await incidents.SaveChangesAsync(cancellationToken);
                return new(Report: CitizenReport.From(report, incident));
            }

            if (await submissions!.TrySaveAsync(cancellationToken))
                return new(Report: CitizenReport.From(report, incident));
            if (await submissions.FindAsync(citizenId, retryKey, cancellationToken) is { } winner)
                return Replay(winner, fingerprint!);
        }

        return new(Conflict: "El incidente cambió durante la solicitud. Reintenta con la misma clave.");
    }

    private static ReportRegistration Replay(ReportSubmission previous, string fingerprint) =>
        previous.Fingerprint == fingerprint ? new(Report: previous.Report, Replayed: true)
            : new(Conflict: "La clave de idempotencia ya se usó con otro contenido.");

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
