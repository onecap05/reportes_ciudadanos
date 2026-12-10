namespace UrbanGo.Incident.Domain.Incidents;

public enum EvidenceKind { Image, Video }

public sealed class ReportEvidence
{
    private ReportEvidence() { }

    public ReportEvidence(Guid id, Guid reportId, string name, string mimeType, int size, string contentHash, DateTimeOffset now)
    {
        Id = IncidentData.RequiredId(id, nameof(id));
        ReportId = IncidentData.RequiredId(reportId, nameof(reportId));
        OriginalName = IncidentData.RequiredText(name, nameof(name));
        MimeType = IncidentData.RequiredText(mimeType, nameof(mimeType));
        Kind = mimeType switch
        {
            "image/jpeg" or "image/png" or "image/webp" => EvidenceKind.Image,
            "video/mp4" or "video/webm" => EvidenceKind.Video,
            _ => throw new ArgumentException("Formato de evidencia no admitido.", nameof(mimeType))
        };
        if (size <= 0) throw new ArgumentOutOfRangeException(nameof(size));
        Size = size;
        ContentHash = IncidentData.RequiredText(contentHash, nameof(contentHash));
        ObjectKey = $"reports/{reportId:N}/{id:N}";
        CreatedAt = TouchedAt = IncidentData.RequiredUtc(now, nameof(now));
    }

    public Guid Id { get; private set; }
    public Guid ReportId { get; private set; }
    public string ObjectKey { get; private set; } = null!;
    public string OriginalName { get; private set; } = null!;
    public string MimeType { get; private set; } = null!;
    public EvidenceKind Kind { get; private set; }
    public int Size { get; private set; }
    public string ContentHash { get; private set; } = null!;
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset TouchedAt { get; private set; }
    public bool Ready { get; private set; }
    public bool PubliclyVisible { get; private set; }

    public void Touch(DateTimeOffset now) => TouchedAt = now.ToUniversalTime();
    public void SetPubliclyVisible(bool value)
    {
        if (value && Kind != EvidenceKind.Image)
            throw new InvalidOperationException("Solo las fotografías se pueden publicar.");
        PubliclyVisible = value;
    }

    public void Complete(int size)
    {
        if (size <= 0) throw new ArgumentOutOfRangeException(nameof(size));
        Size = size;
        Ready = true;
    }
}
