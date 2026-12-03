-- Return coordinate JSON as text so edge vertices retain their exact binary64 round-trip precision.
SET extra_float_digits = 3;

WITH targets AS (
    SELECT "Id", "Name", "StateCode" || "MunicipalityCode" AS code, "Boundary" AS geom
    FROM public.municipalities
    WHERE "StateCode" = '30' AND "MunicipalityCode" IN ('038', '087')
),
vertices AS (
    SELECT t."Id", t."Name", p.geom,
        (SELECT count(*) FROM public.municipalities m WHERE ST_Covers(m."Boundary", p.geom)) AS covers,
        (SELECT count(*) FROM public.municipalities m WHERE ST_Contains(m."Boundary", p.geom)) AS interiors
    FROM targets t CROSS JOIN LATERAL ST_DumpPoints(t.geom) p
    WHERE t.code = '30038'
),
coverage AS (
    SELECT ST_Union("Boundary") AS geom FROM public.municipalities
),
fixtures AS (
    SELECT code AS key, "Id", "Name", ST_PointOnSurface(geom) AS point FROM targets
    UNION ALL
    SELECT 'outside', NULL, NULL, ST_PointOnSurface(ST_Difference(ST_Expand(ST_Envelope(geom), 0.05), geom))
    FROM coverage
    UNION ALL
    (SELECT 'boundary', "Id", "Name", geom FROM vertices WHERE covers = 1 AND interiors = 0 LIMIT 1)
    UNION ALL
    (SELECT 'shared', NULL, NULL, geom FROM vertices WHERE covers > 1 AND interiors = 0 LIMIT 1)
)
SELECT json_object_agg(key, json_build_object(
    'id', "Id", 'name', "Name",
    'body', json_build_object('latitude', ST_Y(point), 'longitude', ST_X(point))::text))
FROM fixtures;
