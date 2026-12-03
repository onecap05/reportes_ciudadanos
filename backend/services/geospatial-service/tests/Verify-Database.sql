DO $verify$
BEGIN
    IF current_database() <> 'geospatial_db' OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') THEN
        RAISE EXCEPTION 'Se requiere PostGIS en geospatial_db';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.municipalities'::regclass AND contype = 'p')
        OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.municipalities'::regclass
            AND contype = 'u' AND conname = 'UQ_municipalities_inegi') THEN
        RAISE EXCEPTION 'Falta la clave primaria o la restriccion unica INEGI';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM geometry_columns
        WHERE f_table_schema = 'public' AND f_table_name = 'municipalities' AND f_geometry_column = 'Boundary'
            AND type = 'MULTIPOLYGON' AND srid = 4326 AND coord_dimension = 2) THEN
        RAISE EXCEPTION 'Boundary debe ser MultiPolygon 2D / EPSG:4326';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'municipalities'
        AND indexname = 'IX_municipalities_boundary' AND indexdef LIKE '%USING gist ("Boundary")%') THEN
        RAISE EXCEPTION 'Falta el indice GiST de Boundary';
    END IF;

    IF (SELECT count(*) FROM public.municipalities
        WHERE "StateCode" = '30' AND "MunicipalityCode" IN ('038', '087')
          AND ST_SRID("Boundary") = 4326 AND ST_IsValid("Boundary") AND NOT ST_IsEmpty("Boundary")) <> 2 THEN
        RAISE EXCEPTION 'Faltan los dos municipios oficiales con limites validos';
    END IF;
END;
$verify$;

SELECT PostGIS_Lib_Version() AS postgis_version;
SELECT "Id", "Name", "StateCode" || "MunicipalityCode" AS cvegeo,
    ST_GeometryType("Boundary") AS geometry_type, ST_NPoints("Boundary") AS points
FROM public.municipalities
WHERE "StateCode" = '30' AND "MunicipalityCode" IN ('038', '087')
ORDER BY cvegeo;
