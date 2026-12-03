namespace UrbanGo.Geospatial.Application;

public interface IGeospatialReadiness
{
    Task<bool> IsReadyAsync(CancellationToken cancellationToken);
}
