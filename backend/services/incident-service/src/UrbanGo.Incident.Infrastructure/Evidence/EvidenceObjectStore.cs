namespace UrbanGo.Incident.Infrastructure.Evidence;

public interface IEvidenceObjectStore
{
    Task PutAsync(string key, string mimeType, byte[] content, CancellationToken cancellationToken);
    Task<byte[]> GetAsync(string key, int size, CancellationToken cancellationToken);
    Task DeleteAsync(string key, CancellationToken cancellationToken);
}
