namespace UrbanGo.Geospatial.Domain.Locations;

public readonly record struct GeographicCoordinates
{
    public GeographicCoordinates(double latitude, double longitude)
    {
        if (!IsValidLatitude(latitude))
            throw new ArgumentOutOfRangeException(nameof(latitude));
        if (!IsValidLongitude(longitude))
            throw new ArgumentOutOfRangeException(nameof(longitude));

        Latitude = latitude;
        Longitude = longitude;
    }

    public double Latitude { get; }
    public double Longitude { get; }

    public static bool IsValidLatitude(double? value) =>
        value is double coordinate && double.IsFinite(coordinate) && coordinate is >= -90 and <= 90;

    public static bool IsValidLongitude(double? value) =>
        value is double coordinate && double.IsFinite(coordinate) && coordinate is >= -180 and <= 180;
}
