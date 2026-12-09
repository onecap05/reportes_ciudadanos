using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Application.Management;

public sealed class WorkOrderRoutePlanner(IRouteOrderReader orders, IRoadRouter roads,
    IIncidentPriorityStore priorities, IPriorityConcentration geospatial, PriorityPolicy priorityPolicy,
    RoutePlanningOptions options, TimeProvider clock)
{
    public async Task<RoutePreview> PreviewAsync(Guid municipalityId, PlanRoute input, CancellationToken ct)
    {
        if (!input.Start.IsValid() || input.End is { } inputEnd && !inputEnd.IsValid())
            throw new RoutePlanningException("invalid_coordinates", "Indica coordenadas válidas para la salida y el destino opcional.");
        if (input.Criterion is not ("efficient" or "priority"))
            throw new RoutePlanningException("invalid_criterion", "Elige el criterio efficient o priority.");
        if (input.OrderIds.Count == 0 || input.OrderIds.Any(id => id == Guid.Empty) ||
            input.OrderIds.Distinct().Count() != input.OrderIds.Count)
            throw new RoutePlanningException("invalid_orders", "Selecciona órdenes con UUID válidos y sin duplicados.");
        if (input.OrderIds.Count > options.MaxStops)
            throw new RoutePlanningException("stop_limit", $"Selecciona hasta {options.MaxStops} órdenes por ruta.");

        var asOf = clock.GetUtcNow();
        var selected = (await orders.ReadAsync(municipalityId, input.OrderIds, ct)).OrderBy(item => item.OrderId).ToArray();
        if (selected.Length != input.OrderIds.Count)
            throw new RoutePlanningException("orders_not_found", "No se encontraron todas las órdenes seleccionadas en este municipio.");
        if (selected.Any(item => item.WorkerId != selected[0].WorkerId || item.CrewId != selected[0].CrewId))
            throw new RoutePlanningException("mixed_workers", "Selecciona órdenes asignadas al mismo trabajador o a la misma cuadrilla.");

        var ineligible = selected.Where(item => item.OrderStatus switch
        {
            WorkOrderStatus.Assigned => item.IncidentStatus != IncidentStatus.Assigned,
            WorkOrderStatus.InProgress => item.IncidentStatus != IncidentStatus.InProgress,
            _ => true
        }).Select(item => new UnplannedOrder(item.OrderId, "ineligible_status")).ToArray();
        if (ineligible.Length != 0)
            throw new RoutePlanningException("orders_ineligible", "Solo se pueden incluir órdenes asignadas o en proceso.", ineligible);
        if (!roads.IsConfigured)
            throw new RoutePlanningException("routing_unavailable", "El servicio de cálculo de rutas no está configurado.");

        // Keep coordinates and indexes stable even when a stop is excluded.
        var invalid = selected.Where(item => !item.Position.IsValid())
            .Select(item => new UnplannedOrder(item.OrderId, "invalid_location")).ToList();
        if (input.FixedOrder && invalid.Count != 0) throw FixedOrderUnavailable();
        selected = selected.Where(item => item.Position.IsValid()).ToArray();
        if (selected.Length == 0)
            throw new RoutePlanningException("no_reachable_orders", "Ninguna orden tiene una ubicación apta para planificar.", invalid);

        var locations = new List<RoutePoint> { input.Start };
        locations.AddRange(selected.Select(item => item.Position));
        var destination = input.End.HasValue ? locations.Count : (int?)null;
        if (input.End is { } end) locations.Add(end);
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(ct);
        budget.CancelAfter(TimeSpan.FromSeconds(options.TimeoutSeconds));
        try
        {
            var matrix = await roads.MatrixAsync(locations, budget.Token);
            if (!matrix.Snappable[0])
                throw new RoutePlanningException("start_off_network", "La salida está demasiado lejos de una calle transitable.");
            if (destination is { } final && (!matrix.Snappable[final] || matrix.Costs[0][final] is null))
                throw new RoutePlanningException("end_unreachable", "No hay un recorrido transitable entre la salida y el destino final.");

            var spatial = await geospatial.ReadAsync(municipalityId, asOf, budget.Token);
            var filter = new PriorityFilter(null, null, null, false, new(0, selected.Length))
            {
                IncidentIds = selected.Select(item => item.IncidentId).ToArray()
            };
            var scores = (await priorities.ReadAsync(municipalityId, filter, priorityPolicy, asOf, spatial, budget.Token))
                .ToDictionary(item => item.IncidentId);
            var candidates = selected.Select((item, index) => new Candidate(index + 1, item, scores.GetValueOrDefault(item.IncidentId))).ToArray();
            var (visits, excluded) = input.FixedOrder
                ? (FixedStops(candidates, input.OrderIds, matrix, destination), (IReadOnlyList<UnplannedOrder>)Array.Empty<UnplannedOrder>())
                : OrderStops(candidates, matrix, input.Criterion, destination);
            invalid.AddRange(excluded);
            if (visits.Count == 0)
                throw new RoutePlanningException("no_reachable_orders", "No se encontró una ruta transitable para las órdenes seleccionadas.", invalid);

            var itinerary = new List<RoutePoint> { input.Start };
            itinerary.AddRange(visits.Select(item => item.Order.Position));
            if (input.End is { } last) itinerary.Add(last);
            var path = await roads.RouteAsync(itinerary, budget.Token);
            var stops = visits.Select((item, index) => new RouteStop(index + 1, item.Order.OrderId, item.Order.IncidentId,
                item.Order.OrderStatus, item.Order.Position, path.Waypoints[index + 1], item.Priority?.Level, item.Priority?.Score)).ToArray();
            var legs = path.Legs.Select((leg, index) => new TravelLeg(index + 1, path.Waypoints[index], path.Waypoints[index + 1],
                leg.DistanceMeters, leg.DurationSeconds)).ToArray();
            var warnings = new List<string> { "Los tiempos corresponden a desplazamientos estimados sin tráfico en tiempo real. Las duraciones del trabajo no están disponibles." };
            if (invalid.Count > 0) warnings.Add("El recorrido es parcial. Revisa las órdenes excluidas antes de utilizarlo.");
            if (spatial.Status != "available" || candidates.Any(item => item.Priority is null ||
                item.Priority.Confirmations is null || item.Priority.Concentration is null))
                warnings.Add("La prioridad municipal de algunas órdenes se calculó con información parcial o aún no está disponible.");
            return new RoutePreview(municipalityId, input.Criterion, "work-order-routing-v1", PriorityPolicy.Version, roads.Name, asOf,
                invalid.Count == 0 ? "complete" : "partial", input.Start, input.End, stops, invalid, legs,
                path.Total.DistanceMeters, path.Total.DurationSeconds, null, path.Geometry, warnings)
            { WorkerId = selected[0].WorkerId, CrewId = selected[0].CrewId, FixedOrder = input.FixedOrder };
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested && budget.IsCancellationRequested)
        {
            throw new RoutePlanningException("routing_timeout", "No se pudo calcular la ruta dentro del tiempo permitido. Vuelve a intentarlo.");
        }
    }

    private static List<Candidate> FixedStops(Candidate[] candidates, IReadOnlyList<Guid> orderIds, RoadMatrix matrix, int? destination)
    {
        var index = candidates.ToDictionary(item => item.Order.OrderId);
        var visits = orderIds.Select(id => index[id]).ToList();
        var current = 0;
        foreach (var stop in visits)
        {
            if (!matrix.Snappable[stop.Index] || matrix.Costs[current][stop.Index] is null) throw FixedOrderUnavailable();
            current = stop.Index;
        }
        if (destination is { } final && matrix.Costs[current][final] is null) throw FixedOrderUnavailable();
        return visits;
    }

    private static RoutePlanningException FixedOrderUnavailable() =>
        new("fixed_order_unreachable", "No existe un recorrido transitable que respete la secuencia indicada.");

    private (List<Candidate> Visits, IReadOnlyList<UnplannedOrder> Excluded) OrderStops(
        Candidate[] candidates, RoadMatrix matrix, string criterion, int? destination)
    {
        var remaining = candidates.Where(item => matrix.Snappable[item.Index]).ToList();
        var visits = new List<Candidate>();
        var current = 0;
        while (remaining.Count != 0)
        {
            var reachable = remaining.Where(item => matrix.Costs[current][item.Index] is not null &&
                (destination is null || matrix.Costs[item.Index][destination.Value] is not null)).ToArray();
            // On a directed road network, consider connectivity before choosing a stop
            // that could strand visits farther up a one-way branch.
            var next = reachable.OrderByDescending(item => reachable.Count(other =>
                    other.Index == item.Index || matrix.Costs[item.Index][other.Index] is not null))
                .ThenBy(item => criterion == "priority" ? Level(item.Priority?.Level) : 0)
                .ThenBy(item => matrix.Costs[current][item.Index]!.DurationSeconds -
                    (criterion == "priority" ? (item.Priority?.Score ?? 0) * options.PrioritySecondsPerPoint : 0))
                .ThenBy(item => matrix.Costs[current][item.Index]!.DistanceMeters)
                .ThenBy(item => Level(item.Priority?.Level)).ThenByDescending(item => item.Priority?.Score)
                .ThenByDescending(item => item.Order.OrderStatus == WorkOrderStatus.InProgress)
                .ThenBy(item => item.Order.OrderId).FirstOrDefault();
            if (next is null) break;
            visits.Add(next);
            remaining.Remove(next);
            current = next.Index;
        }

        var excluded = candidates.Where(item => !matrix.Snappable[item.Index])
            .Select(item => new UnplannedOrder(item.Order.OrderId, "off_network"))
            .Concat(remaining.Select(item => new UnplannedOrder(item.Order.OrderId, "not_connected_to_itinerary"))).ToArray();
        return (visits, excluded);
    }

    private static int Level(string? level) => level switch { "high" => 0, "medium" => 1, "low" => 2, _ => 3 };
    private sealed record Candidate(int Index, RouteOrder Order, PriorityRow? Priority);
}
