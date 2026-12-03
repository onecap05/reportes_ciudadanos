using UrbanGo.Geospatial.Domain.Entities;

namespace UrbanGo.Geospatial.Application.Municipalities;

public sealed class MunicipalityAdministration(IMunicipalityRepository repository)
{
    public Task<ImportResult> ImportAsync(IReadOnlyList<Municipality> municipalities, CancellationToken cancellationToken)
    {
        if (municipalities.Count == 0)
            throw new ArgumentException("No se encontraron municipios para importar.", nameof(municipalities));

        var codes = new HashSet<(string State, string Municipality)>();
        foreach (var municipality in municipalities)
        {
            if (!codes.Add((municipality.StateCode, municipality.MunicipalityCode)))
                throw new ArgumentException(
                    $"Clave INEGI repetida en la importación: {municipality.StateCode}{municipality.MunicipalityCode}.",
                    nameof(municipalities));
        }

        return repository.ImportAsync(municipalities, cancellationToken);
    }

    public Task<bool> SetActiveAsync(string code, bool active, CancellationToken cancellationToken)
    {
        if (!Municipality.IsCode(code, 5))
            throw new ArgumentException("Usa una clave INEGI de 5 dígitos (entidad + municipio).", nameof(code));

        return repository.SetActiveAsync(code[..2], code[2..], active, cancellationToken);
    }
}
