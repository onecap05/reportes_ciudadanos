namespace UrbanGo.Incident.Domain.Incidents;

public sealed record ReportAddress(string? Street = null, string? ExteriorNumber = null, string? Neighborhood = null,
    string? PostalCode = null, string? Municipality = null, string? State = null, string? Reference = null)
{
    public const int NameLength = 160;
    public const int NumberLength = 32;
    public const int PostalCodeLength = 16;
    public const int ReferenceLength = 300;

    public ReportAddress? Normalize()
    {
        var value = new ReportAddress(Clean(Street), Clean(ExteriorNumber), Clean(Neighborhood), Clean(PostalCode),
            Clean(Municipality), Clean(State), Clean(Reference));
        return value == new ReportAddress() ? null : value;
    }

    public bool IsValid() => Valid(Street, NameLength) && Valid(ExteriorNumber, NumberLength)
        && Valid(Neighborhood, NameLength) && Valid(PostalCode, PostalCodeLength) && Valid(Municipality, NameLength)
        && Valid(State, NameLength) && Valid(Reference, ReferenceLength);

    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
    private static bool Valid(string? text, int maxLength) =>
        text is null || (text.Trim().Length <= maxLength && !text.Contains('\0'));
}
