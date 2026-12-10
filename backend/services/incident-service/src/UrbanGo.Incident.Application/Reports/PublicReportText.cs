using System.Text.RegularExpressions;

namespace UrbanGo.Incident.Application.Reports;

public static partial class PublicReportText
{
    private static readonly Regex Email = new(@"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);
    private static readonly Regex Phone = new(@"(?<!\d)(?:\+?52[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)\d{3,4}[\s.-]?\d{4}(?!\d)",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);
    private static readonly Regex Identifier = new(@"\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b",
        RegexOptions.Compiled | RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public static string? Sanitize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var text = Email.Replace(value, "[dato de contacto oculto]");
        text = Phone.Replace(text, "[dato de contacto oculto]");
        return Identifier.Replace(text, "[identificador oculto]");
    }

    public static string SanitizeRequired(string value) =>
        Sanitize(value) ?? throw new InvalidOperationException("El texto público requerido está vacío.");
}
