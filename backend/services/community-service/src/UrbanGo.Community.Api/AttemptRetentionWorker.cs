using UrbanGo.Community.Application;
namespace UrbanGo.Community.Api;
public sealed class AttemptRetentionWorker(ICommunityStore store,ILogger<AttemptRetentionWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try { await store.PruneAttemptsAsync(stop); }
            catch (OperationCanceledException) when (stop.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogWarning("Community attempt retention failed ({ErrorType}).",ex.GetType().Name); }
            try { await Task.Delay(TimeSpan.FromHours(1),stop); }
            catch (OperationCanceledException) when (stop.IsCancellationRequested) { break; }
        }
    }
}
