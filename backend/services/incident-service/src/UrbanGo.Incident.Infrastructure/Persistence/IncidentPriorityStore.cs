using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;
using UrbanGo.Incident.Application.Management;

namespace UrbanGo.Incident.Infrastructure.Persistence;

internal sealed class IncidentPriorityStore(IncidentDbContext db) : IIncidentPriorityStore
{
    private const string Query = """
        WITH spatial AS (
            SELECT * FROM unnest(@geo_ids, @cluster_ids, @geo_levels, @cluster_sizes)
                AS member(id, cluster_id, level, cluster_size)
        ), factors AS (
            SELECT i."Id" AS "IncidentId", i."CategoryCode", i."Status", i."Latitude", i."Longitude", i."CreatedAt",
                greatest(0, floor(extract(epoch FROM (@as_of - i."CreatedAt")) / 86400))::int AS "AgeDays",
                c."Score" AS "Confirmations", c."Level" AS "CommunityLevel", c."OccurredAt" AS "CommunityUpdatedAt",
                least(20, coalesce(c."Score", 0)::bigint * @confirmation_points)::int AS "CommunityPoints",
                s.level AS "Concentration", s.cluster_id AS "ClusterId", s.cluster_size AS "ClusterSize",
                CASE s.level WHEN 'high' THEN 20 WHEN 'medium' THEN 12 WHEN 'low' THEN 6
                    WHEN 'none' THEN 3 ELSE 0 END AS "ConcentrationPoints",
                coalesce((@weights ->> i."CategoryCode")::int, 0) AS "CategoryPoints",
                CASE i."Status" WHEN 'Pending' THEN 15 WHEN 'InReview' THEN 12
                    WHEN 'Assigned' THEN 5 ELSE 3 END AS "StatusPoints",
                w."Status" AS "OrderStatus",
                CASE WHEN w."Status" IN ('Assigned', 'InProgress') THEN -@order_penalty ELSE 0 END AS "OrderPoints"
            FROM public.incidents i
            LEFT JOIN public.incident_community_priority c ON c."IncidentId" = i."Id" AND c."MunicipalityId" = i."MunicipalityId"
            LEFT JOIN public.work_orders w ON w."IncidentId" = i."Id" AND w."MunicipalityId" = i."MunicipalityId"
            LEFT JOIN spatial s ON s.id = i."Id"
            WHERE i."MunicipalityId" = @municipality
              AND (@incident_ids IS NULL OR i."Id" = ANY(@incident_ids))
              AND i."Status" IN ('Pending', 'InReview', 'Assigned', 'InProgress')
              AND (@state IS NULL OR i."Status" = @state)
              AND (@category IS NULL OR i."CategoryCode" = @category)
        ), age AS (
            SELECT *, least(35, "AgeDays"::bigint * @age_points)::int AS "AgePoints" FROM factors
        ), scored AS (
            SELECT *, greatest(0, "AgePoints" + "CommunityPoints" + "ConcentrationPoints" + "CategoryPoints"
                + "StatusPoints" + "OrderPoints") AS "Score" FROM age
        ), classified AS (
            SELECT *, CASE WHEN "Score" >= @high THEN 'high' WHEN "Score" >= @medium THEN 'medium'
                ELSE 'low' END AS "Level" FROM scored
        )
        SELECT * FROM classified WHERE (@level IS NULL OR "Level" = @level)
        ORDER BY CASE WHEN @ascending THEN "Score" END ASC, CASE WHEN NOT @ascending THEN "Score" END DESC,
            "CreatedAt" ASC, "IncidentId" ASC
        OFFSET @skip LIMIT @take
        """;

    public async Task<IReadOnlyList<PriorityRow>> ReadAsync(Guid municipalityId, PriorityFilter filter, PriorityPolicy policy,
        DateTimeOffset asOf, ConcentrationSnapshot concentration, CancellationToken ct) =>
        await db.Database.SqlQueryRaw<PriorityRow>(Query,
            Param("geo_ids", NpgsqlDbType.Array | NpgsqlDbType.Uuid, concentration.Membership.Select(row => row.IncidentId).ToArray()),
            Param("cluster_ids", NpgsqlDbType.Array | NpgsqlDbType.Integer, concentration.Membership.Select(row => row.ClusterId).ToArray()),
            Param("geo_levels", NpgsqlDbType.Array | NpgsqlDbType.Text, concentration.Membership.Select(row => row.Level).ToArray()),
            Param("cluster_sizes", NpgsqlDbType.Array | NpgsqlDbType.Integer, concentration.Membership.Select(row => row.ClusterSize).ToArray()),
            Param("as_of", NpgsqlDbType.TimestampTz, asOf),
            Param("confirmation_points", NpgsqlDbType.Integer, policy.ConfirmationPoints),
            Param("weights", NpgsqlDbType.Jsonb, JsonSerializer.Serialize(policy.CategoryWeights)),
            Param("order_penalty", NpgsqlDbType.Integer, policy.ActiveOrderPenalty),
            Param("municipality", NpgsqlDbType.Uuid, municipalityId),
            Param("incident_ids", NpgsqlDbType.Array | NpgsqlDbType.Uuid, filter.IncidentIds),
            Param("state", NpgsqlDbType.Text, filter.Status?.ToString()),
            Param("category", NpgsqlDbType.Text, filter.CategoryCode),
            Param("age_points", NpgsqlDbType.Integer, policy.AgeDailyPoints),
            Param("high", NpgsqlDbType.Integer, policy.HighThreshold),
            Param("medium", NpgsqlDbType.Integer, policy.MediumThreshold),
            Param("level", NpgsqlDbType.Text, filter.Level),
            Param("ascending", NpgsqlDbType.Boolean, filter.Ascending),
            Param("skip", NpgsqlDbType.Integer, filter.Page.Offset),
            Param("take", NpgsqlDbType.Integer, filter.Page.Limit + 1)).ToListAsync(ct);

    private static NpgsqlParameter Param(string name, NpgsqlDbType type, object? value) =>
        new(name, type) { Value = value ?? DBNull.Value };
}
