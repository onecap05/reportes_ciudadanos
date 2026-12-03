namespace UrbanGo.Geospatial.Domain.Incidents;

public static class ClusterPolicy
{
    public const double DefaultEpsMeters = 150;
    public const int DefaultMinPoints = 3;
    public const int DefaultWindowDays = 30;
    public const int MaximumWindowDays = 90;
    public const int MaximumInput = 3000;
    public const int DefaultHotspotLimit = 20;
    public const int MaximumHotspotLimit = 100;
    public const double FootprintBufferMeters = 25;

    public static bool IsValidEps(double value) => double.IsFinite(value) && value is >= 5 and <= 1000;
    public static bool IsValidMinPoints(int value) => value is >= 2 and <= 30;

    public static ConcentrationLevel Concentration(int count, double incidentsPerSquareKilometer) =>
        (count, incidentsPerSquareKilometer) switch
        {
            (>= 12, >= 40) => ConcentrationLevel.High,
            (>= 6, >= 20) => ConcentrationLevel.Medium,
            (>= 4, >= 10) => ConcentrationLevel.Low,
            _ => ConcentrationLevel.None
        };
}

public enum ConcentrationLevel { None, Low, Medium, High }
