using System.Text.Json.Serialization;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Application.Reports;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ReportInput(string? Title, string? Description, string? CategoryCode,
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Latitude,
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Longitude,
    Guid? ExistingIncidentId = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] ReportAddress? Address = null)
{
    public Dictionary<string, string[]> Validate()
    {
        var errors = ValidateLocation(CategoryCode, Latitude, Longitude);
        if (!Report.IsValidTitle(Title))
            errors["title"] = [$"Escribe un título de hasta {Report.MaxTitleLength} caracteres."];
        if (!Report.IsValidDescription(Description))
            errors["description"] = [$"Escribe una descripción de hasta {Report.MaxDescriptionLength} caracteres."];
        if (ExistingIncidentId == Guid.Empty)
            errors["existingIncidentId"] = ["Envía un UUID de incidente válido."];
        if (Address?.IsValid() == false)
            errors["address"] = ["Revisa la dirección. Calle, colonia, municipio y estado admiten hasta 160 caracteres; número 32, código postal 16 y referencia 300."];
        return errors;
    }

    internal static Dictionary<string, string[]> ValidateLocation(string? categoryCode, double? lat, double? lon)
    {
        var errors = new Dictionary<string, string[]>();
        if (!IncidentCategory.Contains(categoryCode))
            errors["categoryCode"] = ["Selecciona una categoría del catálogo de UrbanGo."];
        ValidateCoordinates(lat, lon, errors);
        return errors;
    }

    public static void ValidateCoordinates(double? lat, double? lon, Dictionary<string, string[]> errors)
    {
        if (lat is not { } latitude || !IncidentAggregate.IsValidLatitude(latitude))
            errors["latitude"] = ["Envía una latitud numérica entre -90 y 90."];
        if (lon is not { } longitude || !IncidentAggregate.IsValidLongitude(longitude))
            errors["longitude"] = ["Envía una longitud numérica entre -180 y 180."];
    }
}
