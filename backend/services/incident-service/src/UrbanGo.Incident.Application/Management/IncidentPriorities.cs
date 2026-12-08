using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Application.Management;

public sealed class PriorityPolicy
{
    public const string Version = "municipal-v1";
    public int AgeDailyPoints { get; init; } = 2;
    public int ConfirmationPoints { get; init; } = 2;
    public int ActiveOrderPenalty { get; init; } = 8;
    public int MediumThreshold { get; init; } = 30;
    public int HighThreshold { get; init; } = 55;
    public Dictionary<string, int> CategoryWeights { get; init; } = [];

    public bool IsValid() => AgeDailyPoints is >= 1 and <= 35 && ConfirmationPoints is >= 1 and <= 20 &&
        ActiveOrderPenalty is >= 0 and <= 25 && MediumThreshold >= 1 && HighThreshold > MediumThreshold &&
        HighThreshold <= 100 && CategoryWeights.All(item => IncidentCategory.Contains(item.Key) && item.Value is >= 0 and <= 10);
}

public sealed record PriorityFilter(IncidentStatus? Status, string? CategoryCode, string? Level, bool Ascending, PageRequest Page)
{
    public Guid[]? IncidentIds { get; init; }
}
public sealed record IncidentConcentration(Guid IncidentId, int? ClusterId, string Level, int? ClusterSize);
public sealed record ConcentrationSnapshot(string Status, DateTimeOffset? From, DateTimeOffset? To,
    double? EpsMeters, int? MinPoints, IReadOnlyList<IncidentConcentration> Membership)
{
    public static ConcentrationSnapshot Missing(string status) => new(status, null, null, null, null, []);
}

public interface IPriorityConcentration
{
    Task<ConcentrationSnapshot> ReadAsync(Guid municipalityId, DateTimeOffset asOf, CancellationToken ct);
}

public interface IIncidentPriorityStore
{
    Task<IReadOnlyList<PriorityRow>> ReadAsync(Guid municipalityId, PriorityFilter filter, PriorityPolicy policy,
        DateTimeOffset asOf, ConcentrationSnapshot concentration, CancellationToken ct);
}

public sealed record PriorityRow(Guid IncidentId, string CategoryCode, string Status, double Latitude, double Longitude,
    int AgeDays, int AgePoints, int? Confirmations, string? CommunityLevel, DateTimeOffset? CommunityUpdatedAt,
    int CommunityPoints, string? Concentration, int? ClusterId, int? ClusterSize, int ConcentrationPoints,
    int CategoryPoints, int StatusPoints, string? OrderStatus, int OrderPoints, int Score, string Level);

public sealed record PriorityFactor(string Key, int Points, bool Available, string Explanation);
public sealed record PriorityRecommendation(Guid IncidentId, string CategoryCode, string Status, double Latitude,
    double Longitude, int AgeDays, int Score, string Level, string Explanation, IReadOnlyList<PriorityFactor> Factors,
    int? Confirmations, string? CommunityPriority, DateTimeOffset? CommunityUpdatedAt, string? Concentration,
    int? ClusterId, int? ClusterSize, bool HasActiveOrder, string? OrderStatus, string SuggestedAction);
public sealed record PriorityPage(Guid MunicipalityId, DateTimeOffset CalculatedAt, string MethodologyVersion,
    PriorityPolicy Policy, string GeospatialStatus, DateTimeOffset? GeospatialFrom,
    DateTimeOffset? GeospatialTo, double? EpsMeters, int? MinPoints, IReadOnlyList<PriorityRecommendation> Items, int? NextOffset);

public sealed class IncidentPriorities(IIncidentPriorityStore store, IPriorityConcentration geospatial,
    PriorityPolicy policy, TimeProvider clock)
{
    public async Task<PriorityPage> ListAsync(Guid municipalityId, PriorityFilter filter, CancellationToken ct)
    {
        var asOf = clock.GetUtcNow();
        var spatial = await geospatial.ReadAsync(municipalityId, asOf, ct);
        var rows = await store.ReadAsync(municipalityId, filter, policy, asOf, spatial, ct);
        var next = filter.Page.Offset + filter.Page.Limit;
        return new(municipalityId, asOf, PriorityPolicy.Version, policy,
            spatial.Status, spatial.From, spatial.To, spatial.EpsMeters, spatial.MinPoints,
            rows.Take(filter.Page.Limit).Select(Explain).ToArray(),
            rows.Count > filter.Page.Limit && next <= PageRequest.MaxOffset ? next : null);
    }

    private static PriorityRecommendation Explain(PriorityRow row)
    {
        var active = row.OrderStatus is nameof(WorkOrderStatus.Assigned) or nameof(WorkOrderStatus.InProgress);
        var (action, orderExplanation) = row.OrderStatus switch
        {
            _ when active => ("follow_active_order", "Ya existe una orden activa. Da seguimiento a esa orden."),
            nameof(WorkOrderStatus.Completed) => ("review_completed_order", "La orden terminó. Revisa su resultado."),
            nameof(WorkOrderStatus.Cancelled) => ("review_cancelled_order", "Existe una orden cancelada. Revisa el antecedente."),
            _ when row.Status is nameof(IncidentStatus.Assigned) or nameof(IncidentStatus.InProgress) =>
                ("review_work_status", "El estado indica atención en curso o asignada; revisa la orden asociada."),
            _ => ("review_for_assignment", "Aún no existe una orden. Revisa el incidente antes de asignarlo.")
        };
        var geography = row.Concentration switch
        {
            null => "Geospatial no confirmó la pertenencia a una concentración para este incidente.",
            "isolated" => "DBSCAN identificó el incidente como aislado.",
            "none" => "Pertenece a un grupo DBSCAN que no alcanza el umbral de hotspot.",
            "low" => "Pertenece a un hotspot de concentración baja.",
            "medium" => "Pertenece a un hotspot de concentración media.",
            _ => "Pertenece a un hotspot de concentración alta."
        };
        PriorityFactor[] factors =
        [
            new("age", row.AgePoints, true, row.AgeDays == 0 ? "El incidente lleva abierto menos de un día completo."
                : $"El incidente lleva abierto {row.AgeDays} día(s) completos."),
            new("community", row.CommunityPoints, row.Confirmations.HasValue, row.Confirmations is { } confirmations
                ? $"Community registró {confirmations} confirmación(es). Su contribución tiene un tope."
                : "Incidente sin un recuento de confirmaciones recibido de Community."),
            new("concentration", row.ConcentrationPoints, row.Concentration is not null, geography),
            new("category", row.CategoryPoints, true, row.CategoryPoints == 0
                ? "La categoría no añade puntos." : $"El peso configurado para la categoría añade {row.CategoryPoints} puntos."),
            new("status", row.StatusPoints, true, row.Status switch
            {
                nameof(IncidentStatus.Pending) => "El incidente está pendiente.",
                nameof(IncidentStatus.InReview) => "El municipio está revisando el incidente.",
                nameof(IncidentStatus.Assigned) => "El incidente está asignado.",
                _ => "La atención está en proceso."
            }),
            new("workOrder", row.OrderPoints, true, orderExplanation)
        ];
        return new(row.IncidentId, row.CategoryCode, row.Status, row.Latitude, row.Longitude, row.AgeDays, row.Score, row.Level,
            string.Join(' ', factors.Where(factor => factor.Points != 0 || factor.Key == "workOrder").Select(factor => factor.Explanation)),
            factors, row.Confirmations, row.CommunityLevel, row.CommunityUpdatedAt, row.Concentration, row.ClusterId,
            row.ClusterSize, active, row.OrderStatus, action);
    }
}
