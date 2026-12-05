using System.Text.Json.Serialization;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Application.Reports;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ReportInput(string? Title, string? Description, string? CategoryCode,
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Latitude,
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Longitude,
    Guid? ExistingIncidentId = null)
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
        return errors;
    }

    internal static Dictionary<string, string[]> ValidateLocation(string? categoryCode, double? lat, double? lon)
    {
        var errors = new Dictionary<string, string[]>();
        if (!IncidentCategory.Contains(categoryCode))
            errors["categoryCode"] = ["Selecciona una categoría del catálogo de UrbanGo."];
        if (lat is not { } latitude || !IncidentAggregate.IsValidLatitude(latitude))
            errors["latitude"] = ["Envía una latitud numérica entre -90 y 90."];
        if (lon is not { } longitude || !IncidentAggregate.IsValidLongitude(longitude))
            errors["longitude"] = ["Envía una longitud numérica entre -180 y 180."];
        return errors;
    }
}
