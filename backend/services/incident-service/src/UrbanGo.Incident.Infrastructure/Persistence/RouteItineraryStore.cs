using System.Linq.Expressions;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class RouteItineraryStore(IncidentDbContext db, TimeProvider clock, IIncidentPriorityStore priorities,
    IPriorityConcentration geospatial, PriorityPolicy policy) : IRouteItineraries
{
    internal static readonly JsonSerializerOptions SnapshotJson = new(JsonSerializerDefaults.Web);
    private static readonly Expression<Func<RouteItinerary, ItinerarySummary>> Summary = row =>
        new(row.Id, row.MunicipalityId, row.WorkerId, row.CreatedAt, row.PublishedAt, row.State, row.Revision, row.CrewId);

    public Task<Page<ItinerarySummary>> ListAsync(Guid municipality, Guid? worker, PageRequest page, CancellationToken ct) =>
        PageAsync(Scoped(municipality, worker).AsNoTracking().OrderByDescending(row => row.CreatedAt)
            .ThenByDescending(row => row.Id).Select(Summary), page, ct);

    public Task<ItinerarySummary?> FindAsync(Guid municipality, Guid id, CancellationToken ct) =>
        Scoped(municipality, null).AsNoTracking().Where(row => row.Id == id).Select(Summary).SingleOrDefaultAsync(ct);

    public async Task<ItineraryView?> ReadAsync(Guid municipality, Guid id, Guid? worker, CancellationToken ct)
    {
        var row = await Scoped(municipality, worker).AsNoTracking().SingleOrDefaultAsync(item => item.Id == id, ct);
        if (row is null) return null;
        var snapshot = Decode(row);
        var ids = snapshot.Stops.Select(stop => stop.OrderId).ToArray();
        var live = await Orders(municipality).Where(order => ids.Contains(order.OrderId) &&
            (!worker.HasValue || order.WorkerId == worker && order.CrewId == row.CrewId &&
                (order.CrewId == null || db.Set<Crew>().Any(crew => crew.Id == order.CrewId && crew.IsActive && crew.LeaderId == worker))))
            .ToDictionaryAsync(order => order.OrderId, ct);
        // A stored line or leg can reveal an unauthorized destination even after removing its stop.
        if (worker.HasValue && snapshot.Stops.Any(stop => !live.TryGetValue(stop.OrderId, out var order) ||
            order.IncidentId != stop.IncidentId))
            return new(ToSummary(row), null, [], true);
        var states = ids.Where(live.ContainsKey).Select(orderId =>
        {
            var order = live[orderId];
            return new ItineraryStopState(order.OrderId, order.IncidentId, order.CategoryCode, order.Status);
        }).ToArray();
        var needsReview = snapshot.Stops.Any(stop => !live.TryGetValue(stop.OrderId, out var order) ||
            !Matches(stop, order, row.WorkerId, row.CrewId));
        return new(ToSummary(row), worker.HasValue ? snapshot with { ExcludedOrders = [] } : snapshot, states, needsReview);
    }

    public async Task<ItinerarySummary?> ReplayAsync(Guid municipality, Guid actor, Guid id, string digest, CancellationToken ct)
    {
        var row = await Scoped(municipality, null).AsNoTracking().SingleOrDefaultAsync(item => item.Id == id, ct);
        if (row is null) return null;
        if (row.CreatedBy != actor || row.Digest != digest) throw new WorkflowConflict("Este identificador ya corresponde a otro borrador.");
        return ToSummary(row);
    }

    public async Task<ItinerarySummary> SaveAsync(Guid municipality, Guid actor, Guid id, RoutePreview preview, string digest,
        CancellationToken ct)
    {
        if (preview.MunicipalityId != municipality || preview.WorkerId == Guid.Empty || preview.Stops.Count is < 1 or > 20)
            throw new WorkflowConflict("La vista previa no corresponde a un itinerario válido.");
        var existing = await ReplayAsync(municipality, actor, id, digest, ct);
        if (existing is not null) return existing;
        try
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await ValidateOrdersAsync(preview, ct);
            var row = new RouteItinerary(id, actor, preview, JsonSerializer.Serialize(preview, SnapshotJson), digest, clock.GetUtcNow());
            db.RouteItineraries.Add(row);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return ToSummary(row);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "PK_route_itineraries" })
        {
            db.ChangeTracker.Clear();
            return await ReplayAsync(municipality, actor, id, digest, ct)
                ?? throw new WorkflowConflict("Este identificador ya corresponde a otro borrador.");
        }
    }

    public async Task<ItinerarySummary> ChangeAsync(Guid municipality, Guid id, ItineraryChange change, bool publish, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var row = await Scoped(municipality, null).SingleOrDefaultAsync(item => item.Id == id, ct)
            ?? throw new ItineraryNotFound();
        if (row.Revision != change.Revision) throw new WorkflowConflict("El itinerario cambió. Actualiza antes de continuar.");
        if (publish)
        {
            var snapshot = Decode(row);
            if (snapshot.ExcludedOrders.Count > 0 && !change.AcknowledgeExcluded)
                throw new WorkflowConflict("Confirma las órdenes excluidas antes de publicar este recorrido parcial.");
            await ValidateOrdersAsync(snapshot, ct);
            if (change.ReplacesId is { } replacedId)
            {
                var replaced = await Scoped(municipality, row.WorkerId)
                    .SingleOrDefaultAsync(item => item.Id == replacedId && item.CrewId == row.CrewId, ct)
                    ?? throw new WorkflowConflict("Solo se puede sustituir un itinerario publicado del mismo trabajador.");
                replaced.Cancel();
            }
            row.Publish(clock.GetUtcNow());
        }
        else row.Cancel();

        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw new WorkflowConflict("El itinerario cambió. Actualiza antes de continuar."); }
        await tx.CommitAsync(ct);
        return ToSummary(row);
    }

    public async Task<Page<PlannableOrder>> OrdersAsync(Guid municipality, Guid worker, PageRequest page, CancellationToken ct, Guid? crewId = null)
    {
        var result = await PageAsync(Orders(municipality).Where(row => row.WorkerId == worker && row.CrewId == crewId &&
                (row.CrewId == null || db.Set<Crew>().Any(crew => crew.Id == row.CrewId && crew.IsActive && crew.LeaderId == worker)) &&
                (row.Status == WorkOrderStatus.Assigned && row.IncidentStatus == IncidentStatus.Assigned ||
                 row.Status == WorkOrderStatus.InProgress && row.IncidentStatus == IncidentStatus.InProgress))
            .OrderByDescending(row => row.CreatedAt).ThenBy(row => row.OrderId), page, ct);
        if (result.Items.Count == 0) return new([], result.NextOffset);
        var now = clock.GetUtcNow();
        var spatial = await geospatial.ReadAsync(municipality, now, ct);
        var scores = (await priorities.ReadAsync(municipality, new(null, null, null, false, new(0, result.Items.Count))
        {
            IncidentIds = result.Items.Select(row => row.IncidentId).ToArray()
        }, policy, now, spatial, ct)).ToDictionary(row => row.IncidentId);
        return new(result.Items.Select(row =>
        {
            var score = scores.GetValueOrDefault(row.IncidentId);
            return new PlannableOrder(row.OrderId, row.IncidentId, row.CategoryCode, row.Status,
                new(row.Latitude, row.Longitude), score?.Level, score?.Score, row.CrewId);
        }).ToArray(), result.NextOffset);
    }

    private async Task ValidateOrdersAsync(RoutePreview preview, CancellationToken ct)
    {
        var ids = preview.Stops.Select(stop => stop.OrderId).ToArray();
        if (preview.CrewId is { } crewId && !await db.Set<Crew>().AnyAsync(crew => crew.Id == crewId && crew.IsActive && crew.LeaderId == preview.WorkerId && crew.MunicipalityId == preview.MunicipalityId, ct))
            throw new WorkflowConflict("La cuadrilla o su responsable cambiaron. Calcula otra ruta.");
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            SELECT "Id" FROM public.work_orders WHERE "MunicipalityId" = {preview.MunicipalityId}
                AND "Id" = ANY({ids}) ORDER BY "Id" FOR SHARE
            """, ct);
        var current = await Orders(preview.MunicipalityId).Where(order => ids.Contains(order.OrderId))
            .ToDictionaryAsync(order => order.OrderId, ct);
        if (preview.Stops.Any(stop => !current.TryGetValue(stop.OrderId, out var order) || !Matches(stop, order, preview.WorkerId, preview.CrewId)))
            throw new WorkflowConflict("Las órdenes o sus ubicaciones cambiaron. Calcula nuevamente el recorrido.");
    }

    private static bool Matches(RouteStop stop, CurrentOrder row, Guid worker, Guid? crewId) =>
        row.WorkerId == worker && row.CrewId == crewId && row.IncidentId == stop.IncidentId &&
        stop.Position == new RoutePoint(row.Latitude, row.Longitude) &&
        (row.Status == WorkOrderStatus.Assigned && row.IncidentStatus == IncidentStatus.Assigned ||
         row.Status == WorkOrderStatus.InProgress && row.IncidentStatus == IncidentStatus.InProgress);

    private IQueryable<RouteItinerary> Scoped(Guid municipality, Guid? worker) =>
        db.RouteItineraries.Where(row => row.MunicipalityId == municipality &&
            (!worker.HasValue || row.WorkerId == worker && row.State == ItineraryState.Published &&
                (row.CrewId == null || db.Set<Crew>().Any(crew => crew.Id == row.CrewId && crew.IsActive && crew.LeaderId == worker))));

    private IQueryable<CurrentOrder> Orders(Guid municipality) =>
        from order in db.WorkOrders.AsNoTracking()
        join incident in db.Incidents.AsNoTracking() on new { Id = order.IncidentId, order.MunicipalityId } equals new { incident.Id, incident.MunicipalityId }
        where order.MunicipalityId == municipality
        select new CurrentOrder
        {
            OrderId = order.Id, IncidentId = incident.Id, WorkerId = order.WorkerId, CrewId = order.CrewId, CategoryCode = incident.CategoryCode,
            Status = order.Status, IncidentStatus = incident.Status, Latitude = incident.Latitude, Longitude = incident.Longitude,
            CreatedAt = order.AssignedAt
        };

    private static async Task<Page<T>> PageAsync<T>(IQueryable<T> query, PageRequest page, CancellationToken ct)
    {
        var rows = await query.Skip(page.Offset).Take(page.Limit + 1).ToArrayAsync(ct);
        var next = page.Offset + page.Limit;
        return new(rows.Take(page.Limit).ToArray(), rows.Length > page.Limit && next <= PageRequest.MaxOffset ? next : null);
    }

    private static ItinerarySummary ToSummary(RouteItinerary row) =>
        new(row.Id, row.MunicipalityId, row.WorkerId, row.CreatedAt, row.PublishedAt, row.State, row.Revision, row.CrewId);
    private static RoutePreview Decode(RouteItinerary row) => JsonSerializer.Deserialize<RoutePreview>(row.Snapshot, SnapshotJson)!;

    private sealed class CurrentOrder
    {
        public Guid OrderId { get; init; }
        public Guid IncidentId { get; init; }
        public Guid WorkerId { get; init; }
        public Guid? CrewId { get; init; }
        public string CategoryCode { get; init; } = "";
        public WorkOrderStatus Status { get; init; }
        public IncidentStatus IncidentStatus { get; init; }
        public double Latitude { get; init; }
        public double Longitude { get; init; }
        public DateTimeOffset CreatedAt { get; init; }
    }
}
