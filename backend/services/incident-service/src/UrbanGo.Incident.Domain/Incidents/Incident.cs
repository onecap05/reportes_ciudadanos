namespace UrbanGo.Incident.Domain.Incidents;

public enum IncidentStatus { Pending, InReview, Assigned, InProgress, Resolved, Rejected, Cancelled }

public sealed class Incident
{
    public Guid Id { get; }
    public Guid MunicipalityId { get; }
    public IncidentStatus Status { get; private set; }
    public DateTimeOffset CreatedAt { get; }

    public Incident(Guid id, Guid municipalityId, DateTimeOffset createdAt)
    {
        if (id == Guid.Empty || municipalityId == Guid.Empty)
            throw new ArgumentException("Se requieren identificadores de incidente y municipio.");
        Id = id;
        MunicipalityId = municipalityId;
        CreatedAt = createdAt;
        Status = IncidentStatus.Pending;
    }

    // Regla de ejemplo: el cierre exige evidencia y personal autorizado.
    // Las demás transiciones se formalizarán antes de implementar persistencia.
    public void Resolve(bool hasRepairEvidence, bool authorized, DateTimeOffset resolvedAt)
    {
        if (!authorized) throw new InvalidOperationException("Operación no autorizada.");
        if (!hasRepairEvidence) throw new InvalidOperationException("Falta evidencia de reparación.");
        if (Status != IncidentStatus.InProgress)
            throw new InvalidOperationException("El incidente debe estar en proceso.");
        if (resolvedAt < CreatedAt) throw new ArgumentException("Fecha de resolución inválida.");
        Status = IncidentStatus.Resolved;
    }
}
