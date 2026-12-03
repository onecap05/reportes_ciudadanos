using Microsoft.AspNetCore.Diagnostics;
using UrbanGo.Geospatial.Infrastructure.Persistence;

namespace UrbanGo.Geospatial.Api;

internal sealed class GeospatialExceptionHandler(ILogger<GeospatialExceptionHandler> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception,
        CancellationToken cancellationToken)
    {
        var unavailable = DatabaseFailure.IsUnavailable(exception);
        logger.LogError("Error en Geospatial. Tipo: {ErrorType}. SQLSTATE: {SqlState}.",
            exception.GetType().Name, DatabaseFailure.SqlState(exception));
        await Results.Problem(
            statusCode: unavailable ? StatusCodes.Status503ServiceUnavailable : StatusCodes.Status500InternalServerError,
            title: unavailable ? "Almacenamiento geoespacial no disponible." : "Error interno de Geospatial.")
            .ExecuteAsync(context);
        return true;
    }
}
