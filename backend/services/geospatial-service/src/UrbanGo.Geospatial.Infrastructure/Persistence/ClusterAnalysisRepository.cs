using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NetTopologySuite.IO;
using Npgsql;
using NpgsqlTypes;
using UrbanGo.Geospatial.Application.Incidents;
using UrbanGo.Geospatial.Domain.Incidents;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

internal sealed class ClusterAnalysisRepository(GeospatialDbContext db) : IClusterAnalysisRepository
{
    private static readonly string Query = LoadQuery();
    private static readonly string[] PublicStatuses = GeoIncident.PublicAnalysisStatuses.Select(status => status.ToString()).ToArray();
    private static readonly string[] OperationalStatuses =
        [nameof(GeoIncidentStatus.Pending), nameof(GeoIncidentStatus.InReview), nameof(GeoIncidentStatus.Assigned), nameof(GeoIncidentStatus.InProgress)];

    public async Task<ClusterSnapshot?> AnalyzeAsync(ClusterQuery query, CancellationToken cancellationToken)
    {
        db.Database.SetCommandTimeout(10);
        var rows = await db.Database.SqlQueryRaw<ClusterRow>(Query,
            Parameter("municipalityId", NpgsqlDbType.Uuid, query.MunicipalityId),
            Parameter("periodStart", NpgsqlDbType.TimestampTz, query.From),
            Parameter("periodEnd", NpgsqlDbType.TimestampTz, query.To),
            Parameter("publicStatuses", NpgsqlDbType.Array | NpgsqlDbType.Text, query.Operational ? OperationalStatuses : PublicStatuses),
            Parameter("category", NpgsqlDbType.Text, query.CategoryCode),
            Parameter("status", NpgsqlDbType.Text, query.Status),
            Parameter("probeLimit", NpgsqlDbType.Integer, ClusterPolicy.MaximumInput + 1),
            Parameter("epsMeters", NpgsqlDbType.Double, query.EpsMeters),
            Parameter("minPoints", NpgsqlDbType.Integer, query.MinPoints),
            Parameter("bufferMeters", NpgsqlDbType.Double, ClusterPolicy.FootprintBufferMeters))
            .ToListAsync(cancellationToken);
        if (rows.Count == 0)
            return null;

        var reader = new WKBReader();
        var groups = rows.Where(row => row.ClusterId.HasValue)
            .Select(row => new ClusterGroup(row.ClusterId!.Value, query.MunicipalityId, row.IncidentCount!.Value,
                row.Longitude!.Value, row.Latitude!.Value, reader.Read(row.Footprint!), row.AreaSquareMeters!.Value,
                JsonSerializer.Deserialize<Dictionary<string, int>>(row.CategoryCounts!)!,
                JsonSerializer.Deserialize<Dictionary<string, int>>(row.StatusCounts!)!,
                new ClusterAge(row.Youngest!.Value, row.MeanAge!.Value, row.Oldest!.Value), row.IncidentIds!))
            .ToArray();
        var summary = rows[0];
        return new(summary.ProjectedSrid, summary.InputCount, summary.IsolatedIncidentIds!, groups);
    }

    private static NpgsqlParameter Parameter(string name, NpgsqlDbType type, object? value) =>
        new(name, type) { Value = value ?? DBNull.Value };

    private static string LoadQuery()
    {
        var type = typeof(ClusterAnalysisRepository);
        using var stream = type.Assembly.GetManifestResourceStream(type, "ClusterAnalysis.sql")
            ?? throw new InvalidOperationException("Consulta de análisis espacial no disponible.");
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }

    private sealed class ClusterRow
    {
        public int ProjectedSrid { get; set; }
        public int InputCount { get; set; }
        public Guid[]? IsolatedIncidentIds { get; set; }
        public int? ClusterId { get; set; }
        public int? IncidentCount { get; set; }
        public Guid[]? IncidentIds { get; set; }
        public double? Longitude { get; set; }
        public double? Latitude { get; set; }
        public byte[]? Footprint { get; set; }
        public double? AreaSquareMeters { get; set; }
        public string? CategoryCounts { get; set; }
        public string? StatusCounts { get; set; }
        public double? Youngest { get; set; }
        public double? MeanAge { get; set; }
        public double? Oldest { get; set; }
    }
}
