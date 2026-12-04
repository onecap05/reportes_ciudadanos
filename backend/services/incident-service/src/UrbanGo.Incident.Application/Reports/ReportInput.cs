using System.Text.Json.Serialization;
using UrbanGo.Incident.Domain.Incidents;
using IncidentAggregate = UrbanGo.Incident.Domain.Incidents.Incident;

namespace UrbanGo.Incident.Application.Reports;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ReportInput(string? Title, string? Description, string? CategoryCode,
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Latitude,
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] double? Longitude)
{
    public Dictionary<string, string[]> Validate()
    {
        var errors = new Dictionary<string, string[]>();
        if (!Report.IsValidTitle(Title))
            errors["title"] = [$"Escribe un título de hasta {Report.MaxTitleLength} caracteres."];
        if (!Report.IsValidDescription(Description))
            errors["description"] = [$"Escribe una descripción de hasta {Report.MaxDescriptionLength} caracteres."];
        if (!IncidentCategory.Contains(CategoryCode))
            errors["categoryCode"] = ["Selecciona una categoría del catálogo de UrbanGo."];
        if (Latitude is not { } latitude || !IncidentAggregate.IsValidLatitude(latitude))
            errors["latitude"] = ["Envía una latitud numérica entre -90 y 90."];
        if (Longitude is not { } longitude || !IncidentAggregate.IsValidLongitude(longitude))
            errors["longitude"] = ["Envía una longitud numérica entre -180 y 180."];
        return errors;
    }
}
