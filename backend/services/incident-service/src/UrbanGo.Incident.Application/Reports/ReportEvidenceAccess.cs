namespace UrbanGo.Incident.Application.Reports;

public sealed record EvidenceLimits(int MaxBytes = 10 * 1024 * 1024, int MaxPerReport = 3);
public sealed record EvidenceMetadata(Guid Id, Guid ReportId, string OriginalName, string MimeType, int Size, DateTimeOffset CreatedAt);
public sealed record EvidenceImage(string OriginalName, string MimeType, byte[] Content);
public sealed record EvidenceDownload(EvidenceMetadata Metadata, byte[] Content);
public enum EvidenceUploadOutcome { Created, Existing, NotFound, LimitReached, Unavailable }
public sealed record EvidenceUpload(EvidenceUploadOutcome Outcome, EvidenceMetadata? Metadata = null);

public sealed class EvidenceStorageException : Exception
{
    public EvidenceStorageException() : base("El almacenamiento de evidencias no está disponible.") { }
}

public interface IReportEvidenceAccess
{
    Task<bool> OwnsReportAsync(Guid citizenId, Guid reportId, CancellationToken cancellationToken);
    Task<IReadOnlyList<EvidenceMetadata>?> ListAsync(Guid citizenId, Guid reportId, CancellationToken cancellationToken);
    Task<EvidenceDownload?> DownloadAsync(Guid citizenId, Guid reportId, Guid evidenceId, CancellationToken cancellationToken);
    Task<EvidenceUpload> UploadAsync(Guid citizenId, Guid reportId, EvidenceImage image, CancellationToken cancellationToken);
}
