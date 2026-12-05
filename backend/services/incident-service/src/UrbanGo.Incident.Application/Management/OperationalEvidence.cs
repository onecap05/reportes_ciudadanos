using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Application.Management;

public abstract record EvidenceTarget(Guid MunicipalityId)
{
    public sealed record Municipal(Guid Municipality, Guid IncidentId, Guid ReportId) : EvidenceTarget(Municipality);
    public sealed record Worker(Guid Municipality, Guid OrderId, Guid WorkerId) : EvidenceTarget(Municipality);
}

public interface IOperationalEvidence
{
    Task<Page<EvidenceMetadata>?> ListAsync(EvidenceTarget target, PageRequest page, CancellationToken ct);
    Task<EvidenceDownload?> DownloadAsync(EvidenceTarget target, Guid evidenceId, CancellationToken ct);
}
