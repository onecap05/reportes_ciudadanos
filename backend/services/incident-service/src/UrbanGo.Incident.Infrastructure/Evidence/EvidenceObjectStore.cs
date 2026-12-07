using UrbanGo.Incident.Application.Reports;

namespace UrbanGo.Incident.Infrastructure.Evidence;

public interface IEvidenceObjectStore
{
    Task PutAsync(string key, string mimeType, Stream content, int size, CancellationToken cancellationToken);
    Task<EvidenceContent> OpenAsync(string key, int size, EvidenceRange? range, CancellationToken cancellationToken);
    Task DeleteAsync(string key, CancellationToken cancellationToken);
}
