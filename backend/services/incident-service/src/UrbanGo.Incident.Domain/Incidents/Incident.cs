namespace UrbanGo.Incident.Domain.Incidents;

public sealed class Incident
{
    private readonly List<Report> _reports = [];

    private Incident() { }

    public Incident(Guid id, Guid municipalityId, string categoryCode, double latitude, double longitude,
        DateTimeOffset createdAt)
    {
        Id = IncidentData.RequiredId(id, nameof(id));
        MunicipalityId = IncidentData.RequiredId(municipalityId, nameof(municipalityId));
        if (!IncidentCategory.Contains(categoryCode))
            throw new ArgumentException("La categoría debe pertenecer al catálogo de UrbanGo.", nameof(categoryCode));
        if (!IsValidLatitude(latitude))
            throw new ArgumentOutOfRangeException(nameof(latitude));
        if (!IsValidLongitude(longitude))
            throw new ArgumentOutOfRangeException(nameof(longitude));

        CategoryCode = categoryCode;
        Latitude = latitude;
        Longitude = longitude;
        CreatedAt = IncidentData.RequiredUtc(createdAt, nameof(createdAt));
        UpdatedAt = CreatedAt;
        Status = IncidentStatus.Pending;
        Revision = 1;
    }

    public Guid Id { get; private set; }
    public Guid MunicipalityId { get; private set; }
    public string CategoryCode { get; private set; } = null!;
    public double Latitude { get; private set; }
    public double Longitude { get; private set; }
    public IncidentStatus Status { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }
    public long Revision { get; private set; }
    public IReadOnlyList<Report> Reports => _reports.AsReadOnly();

    public bool CanLinkReport(Guid municipalityId, string categoryCode) =>
        MunicipalityId == municipalityId && CategoryCode == categoryCode &&
        Status is IncidentStatus.Pending or IncidentStatus.InReview;

    public static bool IsValidLatitude(double value) => double.IsFinite(value) && value is >= -90 and <= 90;
    public static bool IsValidLongitude(double value) => double.IsFinite(value) && value is >= -180 and <= 180;

    public IncidentStatusHistory Review(Guid actor, DateTimeOffset at, string? observation) =>
        ChangeStatus(IncidentStatus.Pending, IncidentStatus.InReview, actor, at, observation);

    public IncidentStatusHistory Reject(Guid actor, DateTimeOffset at, string? reason) =>
        ChangeStatus(IncidentStatus.InReview, IncidentStatus.Rejected, actor, at, RequireReason(reason));

    public IncidentStatusHistory Assign(WorkOrder order, string? observation)
    {
        EnsureOrder(order, WorkOrderStatus.Assigned);
        return ChangeStatus(IncidentStatus.InReview, IncidentStatus.Assigned, order.AssignedBy, order.AssignedAt, observation);
    }

    public IncidentStatusHistory Start(WorkOrder order, string? observation, Guid? actor = null)
    {
        EnsureOrder(order, WorkOrderStatus.InProgress);
        return ChangeStatus(IncidentStatus.Assigned, IncidentStatus.InProgress, actor ?? order.WorkerId, order.StartedAt!.Value, observation);
    }

    public void RecordAssignmentChange(DateTimeOffset at)
    {
        if (Status is not (IncidentStatus.Assigned or IncidentStatus.InProgress)) throw WorkflowConflict.InvalidTransition();
        UpdatedAt = Latest(IncidentData.RequiredUtc(at, nameof(at)), UpdatedAt.AddTicks(TimeSpan.TicksPerMicrosecond));
        Revision = checked(Revision + 1);
    }

    public IncidentStatusHistory Resolve(WorkOrder order, Guid actor, DateTimeOffset at, string? observation)
    {
        EnsureOrder(order, WorkOrderStatus.Completed);
        return ChangeStatus(IncidentStatus.InProgress, IncidentStatus.Resolved, actor, Latest(at, order.UpdatedAt), observation);
    }

    public IncidentStatusHistory Cancel(WorkOrder? order, Guid actor, DateTimeOffset at, string? reason)
    {
        var observation = RequireReason(reason);
        if ((Status is IncidentStatus.Pending or IncidentStatus.InReview) && order is null)
            return ChangeStatus(Status, IncidentStatus.Cancelled, actor, at, observation);

        if (order is null || Status is not (IncidentStatus.Assigned or IncidentStatus.InProgress))
            throw WorkflowConflict.InvalidTransition();

        EnsureOrder(order, Status == IncidentStatus.Assigned ? WorkOrderStatus.Assigned : WorkOrderStatus.InProgress);
        at = Latest(IncidentData.RequiredUtc(at, nameof(at)), UpdatedAt);
        order.Cancel(actor, at, observation);
        return ChangeStatus(Status, IncidentStatus.Cancelled, actor, order.UpdatedAt, observation);
    }

    private IncidentStatusHistory ChangeStatus(IncidentStatus required, IncidentStatus next, Guid actor,
        DateTimeOffset at, string? observation)
    {
        if (Status != required) throw WorkflowConflict.InvalidTransition();
        // Geospatial V1 orders states by timestamp at PostgreSQL microsecond precision.
        var time = Latest(IncidentData.RequiredUtc(at, nameof(at)), UpdatedAt.AddTicks(TimeSpan.TicksPerMicrosecond));
        var revision = checked(Revision + 1);
        var change = new IncidentStatusHistory(Guid.NewGuid(), Id, Status, next,
            IncidentData.RequiredId(actor, nameof(actor)), time, WorkOrder.ValidateObservation(observation), revision);
        Revision = revision;
        UpdatedAt = time;
        Status = next;
        return change;
    }

    private void EnsureOrder(WorkOrder order, WorkOrderStatus status)
    {
        if (order.IncidentId != Id || order.MunicipalityId != MunicipalityId || order.Status != status)
            throw WorkflowConflict.InvalidTransition();
    }

    private static string RequireReason(string? reason) => IncidentData.RequiredText(reason ?? "", nameof(reason));
    private static DateTimeOffset Latest(DateTimeOffset value, DateTimeOffset minimum) => value >= minimum ? value : minimum;

    public Report AddReport(Guid id, string folio, Guid citizenId, string title, string description,
        DateTimeOffset createdAt, Guid? submissionId = null, string? submissionFingerprint = null,
        double? latitude = null, double? longitude = null, ReportAddress? address = null)
    {
        var report = new Report(id, folio, citizenId, Id, title, description, createdAt, submissionId, submissionFingerprint,
            latitude, longitude, address);
        if (_reports.Any(existing => existing.Id == report.Id))
            throw new ArgumentException("El reporte ya está asociado al incidente.", nameof(id));

        var revision = checked(Revision + 1);
        _reports.Add(report);
        Revision = revision;
        if (report.CreatedAt > UpdatedAt)
            UpdatedAt = report.CreatedAt;

        return report;
    }
}
