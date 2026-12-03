using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NetTopologySuite;
using NetTopologySuite.Geometries;
using NetTopologySuite.IO.Converters;
using UrbanGo.Geospatial.Domain.Entities;
using UrbanGo.Geospatial.Infrastructure.Persistence;

namespace UrbanGo.Geospatial.Infrastructure.Import;

public sealed class InegiGeoJsonReader(GeospatialDbContext db, TimeProvider clock)
{
    private const int InegiGeographicSrid = 6365;
    private static readonly JsonSerializerOptions Wgs84 = GeometryOptions(Municipality.BoundarySrid);
    private static readonly JsonSerializerOptions InegiGeographic = GeometryOptions(InegiGeographicSrid);

    public async Task<IReadOnlyList<Municipality>> ReadAsync(Stream stream, CancellationToken cancellationToken)
    {
        try
        {
            using var document = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
            var root = document.RootElement;
            var srid = ReadSrid(root, Municipality.BoundarySrid);
            var now = clock.GetUtcNow();
            if (RequiredString(root, "type") == "Feature")
                return [await ReadFeatureAsync(root, srid, now, cancellationToken)];

            if (RequiredString(root, "type") != "FeatureCollection" ||
                !root.TryGetProperty("features", out var features) || features.ValueKind != JsonValueKind.Array)
                throw new InvalidDataException("El archivo debe contener un Feature o un FeatureCollection GeoJSON.");

            var result = new List<Municipality>();
            foreach (var feature in features.EnumerateArray())
            {
                cancellationToken.ThrowIfCancellationRequested();
                result.Add(await ReadFeatureAsync(feature, srid, now, cancellationToken));
            }
            return result;
        }
        catch (Exception error) when (error is JsonException or ArgumentException)
        {
            throw new InvalidDataException(
                "GeoJSON inválido. Revisa las claves, el nombre y la geometría 2D en EPSG:4326.", error);
        }
    }

    private async Task<Municipality> ReadFeatureAsync(JsonElement feature, int inheritedSrid, DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var featureSrid = ReadSrid(feature, inheritedSrid);
        if (RequiredString(feature, "type") != "Feature" ||
            !feature.TryGetProperty("properties", out var properties) || properties.ValueKind != JsonValueKind.Object ||
            !feature.TryGetProperty("geometry", out var geometry) || geometry.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException("Cada elemento debe ser un Feature con atributos INEGI y geometría.");

        var sourceSrid = ReadSrid(geometry, featureSrid);
        var stateCode = RequiredString(properties, "cve_ent");
        var municipalityCode = RequiredString(properties, "cve_mun");
        var code = RequiredString(properties, "cvegeo");
        if (code != stateCode + municipalityCode)
            throw new InvalidDataException("La clave CVEGEO debe coincidir con CVE_ENT y CVE_MUN.");

        var name = RequiredString(properties, "nomgeo");
        var geometryType = RequiredString(geometry, "type");
        if (geometryType is not ("Polygon" or "MultiPolygon"))
            throw new InvalidDataException($"El límite de {code} debe ser Polygon o MultiPolygon.");

        var options = sourceSrid == InegiGeographicSrid ? InegiGeographic : Wgs84;
        var boundary = geometry.Deserialize<Geometry>(options) switch
        {
            Polygon polygon => polygon.Factory.CreateMultiPolygon([polygon]),
            MultiPolygon polygons => polygons,
            _ => throw new InvalidDataException($"No se pudo leer el límite de {code}.")
        };

        if (sourceSrid == InegiGeographicSrid)
        {
            if (boundary.IsEmpty || !boundary.IsValid)
                throw new InvalidDataException($"El límite de {code} es inválido en el CRS de origen.");

            // The vector service declares geographic Mexico ITRF2008 inside each geometry.
            // Use the declared source SRID in PostGIS rather than just relabeling the coordinates.
            boundary = await db.Database.SqlQuery<MultiPolygon>(
                $"""SELECT ST_Transform({boundary}, 4326) AS "Value" """).SingleAsync(cancellationToken);
        }

        try
        {
            return new Municipality(name, stateCode, municipalityCode, boundary, now);
        }
        catch (ArgumentException error)
        {
            throw new InvalidDataException($"Municipio {code}: {error.Message}", error);
        }
    }

    private static int ReadSrid(JsonElement value, int inheritedSrid)
    {
        if (value.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException("Se esperaba un objeto GeoJSON.");

        if (!value.TryGetProperty("crs", out var crs))
            return inheritedSrid;
        if (crs.ValueKind != JsonValueKind.Object || RequiredString(crs, "type") != "name" ||
            !crs.TryGetProperty("properties", out var properties) || properties.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException("La declaración CRS debe identificar el sistema de referencia por nombre.");

        return RequiredString(properties, "name") switch
        {
            "EPSG:4326" or "urn:ogc:def:crs:OGC:1.3:CRS84" => Municipality.BoundarySrid,
            "EPSG:6365" => InegiGeographicSrid,
            _ => throw new InvalidDataException("Para otros CRS, exporta como GeoJSON RFC 7946 en EPSG:4326.")
        };
    }

    private static JsonSerializerOptions GeometryOptions(int srid) => new()
    {
        Converters =
        {
            new GeoJsonConverterFactory(NtsGeometryServices.Instance.CreateGeometryFactory(srid: srid))
        }
    };

    private static string RequiredString(JsonElement source, string name)
    {
        if ((!source.TryGetProperty(name, out var value) && !source.TryGetProperty(name.ToUpperInvariant(), out value)) ||
            value.ValueKind != JsonValueKind.String || value.GetString() is not { } text)
            throw new InvalidDataException($"Falta el atributo de texto {name}.");
        return text;
    }
}
