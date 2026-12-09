using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Application.Reports;

public sealed record CitizenReport(Guid Id, Guid IncidentId, string Folio, string Title, string Description,
    string CategoryCode, Guid MunicipalityId, double Latitude, double Longitude, DateTimeOffset CreatedAt, IncidentStatus Status,
    ReportAddress? Address = null)
{
    public static CitizenReport From(Report report, IncidentAggregate incident) =>
        new(report.Id, incident.Id, report.Folio, report.Title, report.Description, incident.CategoryCode,
            incident.MunicipalityId, report.Latitude ?? incident.Latitude, report.Longitude ?? incident.Longitude,
            report.CreatedAt, incident.Status, report.Address);
}

public sealed record PublicIncidentAddress(string? Street, string? ExteriorNumber, string? Neighborhood,
    string? Municipality, string? State);
public sealed record PublicReportContent(string Title, string Folio, string Description, DateTimeOffset CreatedAt,
    PublicIncidentAddress? Address);
public sealed record PublicIncidentHistory(IncidentStatus Status, DateTimeOffset OccurredAt);
public sealed record PublicIncidentDetails(Guid IncidentId, Guid MunicipalityId, string CategoryCode,
    double Latitude, double Longitude, IncidentStatus Status, DateTimeOffset CreatedAt,
    PublicReportContent? Report, IReadOnlyList<PublicIncidentHistory> History);
public sealed record PublicCandidateDetails(string Title, string Folio, PublicIncidentAddress? Address);

public interface IReportRepository
{
    Task<long> NextFolioNumberAsync(CancellationToken cancellationToken);
    Task<IReadOnlyList<CitizenReport>> ListAsync(Guid citizenId, int offset, int limit, CancellationToken cancellationToken);
    Task<CitizenReport?> FindAsync(Guid citizenId, Guid reportId, CancellationToken cancellationToken);
    Task<IReadOnlyList<PublicIncidentDetails>> PublicDetailsAsync(Guid[] incidentIds, CancellationToken cancellationToken);
}
