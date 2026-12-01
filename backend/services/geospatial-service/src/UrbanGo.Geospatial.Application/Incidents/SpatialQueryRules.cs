using UrbanGo.Geospatial.Domain.Locations;

namespace UrbanGo.Geospatial.Application.Incidents;

public static class SpatialQueryRules
{
    public const int DefaultLimit = 50;
    public const int MaximumLimit = 100;
    public const int MaximumRadiusMeters = 50_000;
    public const int MaximumBoundsSpanDegrees = 5;

    public static bool HasValidRadius(double radius) =>
        double.IsFinite(radius) && radius is >= 1 and <= MaximumRadiusMeters;

    public static bool HasValidBounds(double south, double west, double north, double east) =>
        GeographicCoordinates.IsValidLatitude(south) && GeographicCoordinates.IsValidLatitude(north) &&
        GeographicCoordinates.IsValidLongitude(west) && GeographicCoordinates.IsValidLongitude(east) &&
        north > south && east > west &&
        north - south <= MaximumBoundsSpanDegrees && east - west <= MaximumBoundsSpanDegrees;
}
