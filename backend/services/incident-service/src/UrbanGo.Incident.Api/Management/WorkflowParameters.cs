using System.Globalization;
using System.Text.Json.Serialization;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Api.Management;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record StatusRequest(string? Status, long Revision, string? Observation);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record AssignmentRequest(Guid WorkerId, long Revision, string? Observation, Guid? CrewId = null);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record OperationRequest(long Revision, string? Observation);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record ProgressInput(long Revision, int? Progress, string? Observation);

internal sealed class WorkflowParameters(IQueryCollection query)
{
    private static readonly string[] DateFormats = ["yyyy-MM-dd", "yyyy-MM-dd'T'HH:mm:ssK", "yyyy-MM-dd'T'HH:mm:ss.FFFFFFFK"];
    public Dictionary<string, string[]> Errors { get; } = [];

    public PageRequest Page() => new(Integer("offset", 0, 0, PageRequest.MaxOffset), Integer("limit", 20, 1, 100));

    public IncidentFilter IncidentFilter()
    {
        var category = Text("categoryCode");
        if (category is not null && !IncidentCategory.Contains(category)) Error("categoryCode", "Selecciona una categoría del catálogo.");
        var folio = Text("folio")?.Trim().ToUpperInvariant();
        if (folio is not null && (folio.Length == 0 || folio.Length > 64))
            Error("folio", "Envía un folio válido.");
        var from = Date("from");
        var to = Date("to");
        if (from.HasValue && to.HasValue && from >= to) Error("to", "La fecha final debe ser posterior a la inicial.");
        var order = Text("order");
        if (order is not (null or "asc" or "desc")) Error("order", "Envía asc o desc.");
        return new(Status<IncidentStatus>("status"), category, from, to, folio, order == "asc", Page());
    }

    public OrderFilter OrderFilter(bool history) => new(Status<WorkOrderStatus>("status"), history, Page());

    public PriorityFilter Priorities()
    {
        var category = Text("categoryCode");
        if (category is not null && !IncidentCategory.Contains(category)) Error("categoryCode", "Selecciona una categoría del catálogo.");
        Guid? incidentId = null;
        var rawIncidentId = Text("incidentId");
        if (rawIncidentId is not null)
        {
            if (Guid.TryParse(rawIncidentId, out var parsed) && parsed != Guid.Empty) incidentId = parsed;
            else Error("incidentId", "Envía un UUID de incidente válido.");
        }
        var level = Text("level");
        if (level is not (null or "low" or "medium" or "high")) Error("level", "Envía low, medium o high.");
        var order = Text("order");
        if (order is not (null or "asc" or "desc")) Error("order", "Envía asc o desc.");
        return new(Status<IncidentStatus>("status"), category, level, order == "asc", Page())
        {
            IncidentIds = incidentId is { } id ? [id] : null
        };
    }

    public static bool ReadStatus<T>(string? value, out T status) where T : struct, Enum
    {
        return Enum.TryParse(value, ignoreCase: true, out status) &&
            string.Equals(Enum.GetName(status), value, StringComparison.OrdinalIgnoreCase);
    }

    public static Dictionary<string, string[]> MutationErrors(long revision, string? observation)
    {
        var errors = new Dictionary<string, string[]>();
        if (revision <= 0) errors["revision"] = ["Envía la revisión positiva del recurso."];
        if (observation?.Length > WorkOrder.MaxObservationLength)
            errors["observation"] = [$"Envía una observación de hasta {WorkOrder.MaxObservationLength} caracteres."];
        return errors;
    }

    private T? Status<T>(string name) where T : struct, Enum
    {
        var raw = Text(name);
        if (raw is null) return null;
        if (ReadStatus<T>(raw, out var status)) return status;
        Error(name, "Selecciona un estado válido.");
        return null;
    }

    private int Integer(string name, int fallback, int min, int max)
    {
        var raw = Text(name);
        if (raw is null) return fallback;
        if (int.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out var value) && value >= min && value <= max)
            return value;
        Error(name, $"Envía un entero entre {min} y {max}.");
        return fallback;
    }

    private DateTimeOffset? Date(string name)
    {
        var raw = Text(name);
        if (raw is null) return null;
        if (DateTimeOffset.TryParseExact(raw, DateFormats, CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var date)) return date;
        Error(name, "Envía una fecha ISO 8601.");
        return null;
    }

    private string? Text(string name)
    {
        if (!query.TryGetValue(name, out var values)) return null;
        if (values.Count == 1) return values[0];
        Error(name, "Envía el parámetro una sola vez.");
        return null;
    }

    private void Error(string name, string message) => Errors[name] = [message];
}
