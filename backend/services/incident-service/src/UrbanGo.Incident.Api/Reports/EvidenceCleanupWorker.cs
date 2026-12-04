using UrbanGo.Incident.Infrastructure.Persistence;

namespace UrbanGo.Incident.Api.Reports;

internal sealed class EvidenceCleanupWorker(IServiceScopeFactory scopes, TimeProvider clock, ILogger<EvidenceCleanupWorker> logger)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(5), clock);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<ReportEvidenceAccess>()
                    .CleanExpiredAsync(clock.GetUtcNow().AddHours(-1), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception error) { logger.LogWarning(error, "No se pudo completar la limpieza de evidencias pendientes."); }
        }
    }
}
