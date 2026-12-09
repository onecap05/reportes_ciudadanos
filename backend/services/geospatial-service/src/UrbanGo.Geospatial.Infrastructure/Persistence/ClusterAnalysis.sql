WITH municipality AS MATERIALIZED (
    SELECT "Id",
        32600 + LEAST(60, 1 + floor((ST_X(ST_PointOnSurface("Boundary")) + 180) / 6)::integer) AS srid
    FROM public.municipalities
    WHERE "Id" = @municipalityId AND "IsActive"
), incident_input AS MATERIALIZED (
    SELECT i."IncidentId", i."CategoryCode", i."Status", i."Location", i."CreatedAt", m.srid
    FROM municipality AS m
    JOIN public.geo_incidents AS i ON i."MunicipalityId" = m."Id"
    WHERE i."CreatedAt" >= @periodStart AND i."CreatedAt" < @periodEnd
        AND NOT i."HasStatusConflict" AND i."Status" = ANY(@publicStatuses)
        AND (@category IS NULL OR i."CategoryCode" = @category)
        AND (@status IS NULL OR i."Status" = @status)
    LIMIT @probeLimit
), input_count AS (
    SELECT count(*)::integer AS total FROM incident_input
), projected AS MATERIALIZED (
    SELECT "IncidentId", "CategoryCode", "Status", "CreatedAt", srid,
        ST_Transform("Location", srid) AS metric
    FROM incident_input
    WHERE (SELECT total FROM input_count) < @probeLimit
), classified AS MATERIALIZED (
    SELECT *, ST_ClusterDBSCAN(metric, @epsMeters, @minPoints) OVER (ORDER BY "IncidentId") AS cluster_id
    FROM projected
), isolated AS (
    SELECT COALESCE(array_agg("IncidentId" ORDER BY "IncidentId"), ARRAY[]::uuid[]) AS ids
    FROM classified
    WHERE cluster_id IS NULL
), shapes AS (
    SELECT cluster_id, count(*)::integer AS incident_count,
        array_agg("IncidentId" ORDER BY "IncidentId") AS incident_ids,
        ST_Collect(metric ORDER BY "IncidentId") AS locations,
        EXTRACT(EPOCH FROM (@periodEnd - max("CreatedAt")))::double precision / 86400 AS youngest,
        avg(EXTRACT(EPOCH FROM (@periodEnd - "CreatedAt")))::double precision / 86400 AS mean_age,
        EXTRACT(EPOCH FROM (@periodEnd - min("CreatedAt")))::double precision / 86400 AS oldest
    FROM classified
    WHERE cluster_id IS NOT NULL
    GROUP BY cluster_id
), distributions AS (
    SELECT cluster_id,
        jsonb_object_agg(code, n) FILTER (WHERE category) AS category_counts,
        jsonb_object_agg(code, n) FILTER (WHERE NOT category) AS status_counts
    FROM (
        SELECT cluster_id, COALESCE("CategoryCode", "Status") AS code,
            GROUPING("CategoryCode") = 0 AS category, count(*)::integer AS n
        FROM classified
        WHERE cluster_id IS NOT NULL
        GROUP BY GROUPING SETS ((cluster_id, "CategoryCode"), (cluster_id, "Status"))
    ) AS counts
    GROUP BY cluster_id
), footprints AS MATERIALIZED (
    SELECT shapes.*, ST_Centroid(locations) AS center,
        ST_Buffer(ST_ConvexHull(locations), @bufferMeters, 'quad_segs=4') AS footprint
    FROM shapes
)
SELECT m.srid AS "ProjectedSrid", n.total AS "InputCount",
    CASE WHEN row_number() OVER (ORDER BY s.cluster_id) = 1 THEN noise.ids END AS "IsolatedIncidentIds",
    s.cluster_id AS "ClusterId", s.incident_count AS "IncidentCount",
    s.incident_ids AS "IncidentIds",
    ST_X(ST_Transform(s.center, 4326)) AS "Longitude",
    ST_Y(ST_Transform(s.center, 4326)) AS "Latitude",
    ST_AsEWKB(ST_Transform(s.footprint, 4326)) AS "Footprint",
    ST_Area(s.footprint) AS "AreaSquareMeters",
    d.category_counts::text AS "CategoryCounts", d.status_counts::text AS "StatusCounts",
    s.youngest AS "Youngest", s.mean_age AS "MeanAge", s.oldest AS "Oldest"
FROM municipality AS m
CROSS JOIN input_count AS n
CROSS JOIN isolated AS noise
LEFT JOIN footprints AS s ON true
LEFT JOIN distributions AS d ON d.cluster_id = s.cluster_id
ORDER BY s.cluster_id
