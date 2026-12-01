using Microsoft.EntityFrameworkCore;
using UrbanGo.Geospatial.Application.Municipalities;
using UrbanGo.Geospatial.Domain.Entities;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

internal sealed class MunicipalityRepository(GeospatialDbContext db, TimeProvider clock) : IMunicipalityRepository
{
    public async Task<IReadOnlyList<MunicipalitySummary>> ListAsync(bool includeInactive,
        CancellationToken cancellationToken) =>
        await db.Municipalities.AsNoTracking()
            .Where(item => includeInactive || item.IsActive)
            .OrderBy(item => item.Name).ThenBy(item => item.StateCode).ThenBy(item => item.MunicipalityCode)
            .Select(item => new MunicipalitySummary(item.Id, item.Name, item.StateCode, item.MunicipalityCode,
                item.IsActive))
            .ToListAsync(cancellationToken);

    public Task<MunicipalityDetail?> GetAsync(Guid id, CancellationToken cancellationToken) =>
        db.Municipalities.AsNoTracking().Where(item => item.Id == id)
            .Select(item => new MunicipalityDetail(item.Id, item.Name, item.StateCode, item.MunicipalityCode,
                item.IsActive, item.CreatedAt, item.UpdatedAt))
            .SingleOrDefaultAsync(cancellationToken);

    public Task<MunicipalityBoundary?> GetBoundaryAsync(Guid id, CancellationToken cancellationToken) =>
        db.Municipalities.AsNoTracking().Where(item => item.Id == id)
            .Select(item => new MunicipalityBoundary(
                new MunicipalitySummary(item.Id, item.Name, item.StateCode, item.MunicipalityCode, item.IsActive),
                item.Boundary))
            .SingleOrDefaultAsync(cancellationToken);

    public async Task<ImportResult> ImportAsync(IReadOnlyList<Municipality> municipalities,
        CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        await LockAdministrativeWritesAsync(cancellationToken);
        var inserted = 0;
        var updated = 0;
        var now = clock.GetUtcNow();
        foreach (var municipality in municipalities)
        {
            var stored = await FindByCodeAsync(municipality.StateCode, municipality.MunicipalityCode,
                cancellationToken);
            if (stored is null)
            {
                db.Municipalities.Add(municipality);
                inserted++;
            }
            else if (stored.UpdateTerritory(municipality, now))
            {
                updated++;
            }
        }

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return new ImportResult(inserted, updated, municipalities.Count - inserted - updated);
    }

    public async Task<bool> SetActiveAsync(string stateCode, string municipalityCode, bool active,
        CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        await LockAdministrativeWritesAsync(cancellationToken);
        var stored = await FindByCodeAsync(stateCode, municipalityCode, cancellationToken);
        if (stored is null)
            return false;

        stored.SetActive(active, clock.GetUtcNow());
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    private Task<Municipality?> FindByCodeAsync(string stateCode, string municipalityCode,
        CancellationToken cancellationToken) =>
        db.Municipalities.SingleOrDefaultAsync(item => item.StateCode == stateCode &&
            item.MunicipalityCode == municipalityCode, cancellationToken);

    // Serialize the read/update pair across administrative runs, including a new municipality.
    private Task LockAdministrativeWritesAsync(CancellationToken cancellationToken) =>
        db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(32763, 1)", cancellationToken);
}
