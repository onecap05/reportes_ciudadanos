using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Application.Reports;

public sealed record EvidenceLimits(int MaxBytes = 10 * 1024 * 1024, int MaxPerReport = 3,
    int MaxVideoBytes = 100 * 1024 * 1024, int MaxVideosPerReport = 2)
{
    public int Bytes(EvidenceKind kind) => kind == EvidenceKind.Image ? MaxBytes : MaxVideoBytes;
    public int Count(EvidenceKind kind) => kind == EvidenceKind.Image ? MaxPerReport : MaxVideosPerReport;
}

public sealed record EvidenceMetadata(Guid Id, Guid ReportId, string OriginalName, string MimeType, int Size,
    DateTimeOffset CreatedAt, string Kind, bool PubliclyVisible = false);
public sealed record PublicEvidenceMetadata(Guid Id, string MimeType);
public sealed record EvidenceImage(string OriginalName, string MimeType, byte[] Content);
public sealed record EvidenceMedia(string OriginalName, string MimeType, EvidenceKind Kind, Stream Content, int Size,
    string? SourceHash = null);
public readonly record struct EvidenceRange(long Start, long End)
{
    public long Length => End - Start + 1;
}

public sealed record EvidenceContent(Stream Stream, IDisposable Owner) : IDisposable
{
    public void Dispose() => Owner.Dispose();
}

public sealed record EvidenceDownload(EvidenceMetadata Metadata,
    Func<EvidenceRange?, CancellationToken, Task<EvidenceContent>> OpenAsync);
public enum EvidenceUploadOutcome { Created, Existing, NotFound, LimitReached, Unavailable }
public sealed record EvidenceUpload(EvidenceUploadOutcome Outcome, EvidenceMetadata? Metadata = null);
public enum EvidencePublicationOutcome { Updated, NotFound, UnsupportedKind }

public sealed class EvidenceStorageException : Exception
{
    public EvidenceStorageException() : base("El almacenamiento de evidencias no está disponible.") { }
}

public interface IReportEvidenceAccess
{
    Task<bool> OwnsReportAsync(Guid citizenId, Guid reportId, CancellationToken cancellationToken);
    Task<IReadOnlyList<EvidenceMetadata>?> ListAsync(Guid citizenId, Guid reportId, CancellationToken cancellationToken);
    Task<EvidenceDownload?> DownloadAsync(Guid citizenId, Guid reportId, Guid evidenceId, CancellationToken cancellationToken);
    Task<EvidenceUpload> UploadAsync(Guid citizenId, Guid reportId, EvidenceMedia media, CancellationToken cancellationToken);
    Task<EvidencePublicationOutcome> SetPubliclyVisibleAsync(Guid citizenId, Guid reportId, Guid evidenceId,
        bool publiclyVisible, CancellationToken cancellationToken);
    Task<IReadOnlyList<PublicEvidenceMetadata>> ListPublicAsync(Guid incidentId, CancellationToken cancellationToken);
    Task<EvidenceDownload?> DownloadPublicAsync(Guid incidentId, Guid evidenceId, CancellationToken cancellationToken);
}
