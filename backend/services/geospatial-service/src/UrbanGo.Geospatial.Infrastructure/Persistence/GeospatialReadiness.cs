using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using UrbanGo.Geospatial.Application;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

internal sealed class GeospatialReadiness(GeospatialDbContext db, ILogger<GeospatialReadiness> logger)
    : IGeospatialReadiness
{
    public async Task<bool> IsReadyAsync(CancellationToken cancellationToken)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(5));

        try
        {
            return await db.Database.SqlQueryRaw<bool>("""
                SELECT (PostGIS_Lib_Version() IS NOT NULL
                    AND to_regclass('public.municipalities') IS NOT NULL
                    AND to_regclass('public.geo_incidents') IS NOT NULL
                    AND to_regclass('public.geo_incident_inbox') IS NOT NULL) AS "Value"
                """).SingleAsync(deadline.Token);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("Se agotó el tiempo de comprobación de PostgreSQL/PostGIS.");
            return false;
        }
        catch (Exception error) when (DatabaseFailure.IsUnavailable(error))
        {
            logger.LogWarning("PostgreSQL/PostGIS no disponible. Tipo: {ErrorType}. SQLSTATE: {SqlState}.",
                error.GetType().Name, DatabaseFailure.SqlState(error));
            return false;
        }
    }
}
