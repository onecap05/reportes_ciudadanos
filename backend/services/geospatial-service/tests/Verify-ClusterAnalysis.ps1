param([string]$Gateway = 'http://localhost:8080', [int]$OfflinePort = 5186, [string]$OfflineBase)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../../../..')
$suffix = [guid]::NewGuid().ToString('N')
$categories = @{}
foreach ($key in 'chain','dense','different','high','small','noise','large') { $categories[$key] = "$key-$suffix" }
$api = "$Gateway/api/geo"
$offline = "urbango-geo-cluster-offline-$suffix"
$offlineStarted = $false
$seeded = $false
$start = '2003-01-01T00:00:00Z'
$end = '2003-02-01T00:00:00Z'

function Assert([bool]$Condition, [string]$Message) {
    if (!$Condition) { throw $Message }
}

function Db([string]$Sql) {
    $rows = $Sql | docker compose exec -T postgres sh -c 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d geospatial_db'
    Assert ($LASTEXITCODE -eq 0) 'Fallo una consulta de PostgreSQL.'
    $rows
}

function Get-Analysis([string]$Resource, [hashtable]$Fields = @{}, [int]$Expected = 200, [string]$Base = $api) {
    $query = $request.Clone()
    foreach ($key in $Fields.Keys) { $query[$key] = $Fields[$key] }
    $pairs = @($query.Keys | Where-Object { $null -ne $query[$_] } |
        ForEach-Object { "$_=$([Uri]::EscapeDataString([string]$query[$_]))" })
    $url = "$Base/${Resource}?$($pairs -join '&')"
    $raw = @(curl.exe -sS --max-time 20 -w '\n%{content_type}\n%{http_code}' $url)
    Assert ($LASTEXITCODE -eq 0 -and $raw[-1] -eq "$Expected") "Se esperaba HTTP $Expected para $url. Resultado $($raw[-1])."
    if ($Expected -eq 200 -and $query.format -eq 'geojson') {
        Assert ($raw[-2] -like 'application/geo+json*') 'Content-Type GeoJSON incorrecto.'
    }
    ($raw[0..($raw.Count - 3)] -join "`n") | ConvertFrom-Json
}

$fingerprintSql = @'
SELECT md5(concat_ws('|',
  (SELECT string_agg(row_to_json(m)::text, ',' ORDER BY "Id") FROM municipalities m),
  (SELECT string_agg(row_to_json(i)::text, ',' ORDER BY "IncidentId") FROM geo_incidents i),
  (SELECT string_agg(row_to_json(e)::text, ',' ORDER BY "EventId") FROM geo_incident_inbox e),
  (SELECT string_agg("MigrationId", ',' ORDER BY "MigrationId") FROM "__EFMigrationsHistory")));
'@

function Fixture([string]$Municipality, [int]$Dx, [int]$Dy, [string]$Category, [string]$Status = 'Assigned',
    [string]$Created = '2003-01-10T00:00:00Z', [string]$Conflict = 'false') {
    "('$Municipality'::uuid,$Dx,$Dy,'$Category','$Status','$Created'::timestamptz,$Conflict)"
}

try {
    $fingerprint = Db $fingerprintSql
    $data = Db @'
SELECT json_object_agg("MunicipalityCode", json_build_object('id', "Id", 'active', "IsActive"))
FROM municipalities WHERE "StateCode" = '30' AND "MunicipalityCode" IN ('087','038');
'@ | ConvertFrom-Json
    $xalapa = $data.'087'.id
    $coatepec = $data.'038'.id
    Assert ($data.'087'.active -and $data.'038'.active) 'Se requieren Xalapa y Coatepec activos.'
    $request = @{ municipalityId = $xalapa; from = $start; to = $end }
    $values = @(
        (Fixture $xalapa 0 0 $categories.chain 'Assigned' $start)
        (Fixture $xalapa 120 0 $categories.chain)
        (Fixture $xalapa 240 0 $categories.chain)
        (Fixture $xalapa 360 0 $categories.chain 'InProgress')
        (0..2 | ForEach-Object { Fixture $xalapa (700 + 10 * $_) 0 $categories.dense })
        (0..2 | ForEach-Object { Fixture $xalapa (700 + 10 * $_) 15 $categories.different 'InProgress' })
        (0..11 | ForEach-Object { Fixture $xalapa (1300 + 7 * ($_ % 4)) (7 * [Math]::Floor($_ / 4)) $categories.high 'Resolved' })
        (0..2 | ForEach-Object { Fixture $xalapa (-700 + 10 * $_) 0 $categories.small 'Resolved' })
        (Fixture $xalapa -1300 0 $categories.noise)
        (0..2 | ForEach-Object { Fixture $coatepec (10 * $_) 0 $categories.chain })
        (Fixture $xalapa 0 0 $categories.chain 'Pending')
        (Fixture $xalapa 0 0 $categories.chain 'InReview' '2005-01-10T00:00:00Z')
        (Fixture $xalapa 0 0 $categories.chain 'Rejected')
        (Fixture $xalapa 0 0 $categories.chain 'Cancelled')
        (Fixture $xalapa 0 0 $categories.chain 'Assigned' '2003-01-10T00:00:00Z' 'true')
        (Fixture $xalapa 0 0 $categories.chain 'Assigned' '2002-12-31T23:59:59Z')
        (Fixture $xalapa 0 0 $categories.chain 'Assigned' $end)
    ) -join ",`n"
    $seeded = $true
    $testData = Db (@'
WITH fixture(municipality, dx, dy, category, status, created, conflict) AS (VALUES {0}),
anchors AS (
    SELECT "Id", "Boundary", ST_Transform(ST_PointOnSurface("Boundary"), 32614) AS anchor
    FROM municipalities WHERE "Id" IN ('{1}', '{2}')
), located AS (
    SELECT f.*, "Boundary", ST_Transform(ST_Translate(anchor, dx, dy), 4326) AS point
    FROM fixture f JOIN anchors a ON f.municipality = a."Id"
), seeded AS (
    INSERT INTO geo_incidents ("IncidentId","MunicipalityId","CategoryCode","Status","Location","CreatedAt","UpdatedAt","LastEventAt","HasStatusConflict")
    SELECT gen_random_uuid(), municipality, category, status, point, created, created, created, conflict
    FROM located WHERE ST_Contains("Boundary", point)
    RETURNING "IncidentId", "CategoryCode"
)
SELECT json_build_object('inserted', (SELECT count(*) FROM seeded),
    'noiseId', (SELECT "IncidentId" FROM seeded WHERE "CategoryCode" = '{3}'),
    'geodesic120', (SELECT ST_Distance(a.point::geography, b.point::geography) FROM located a, located b
        WHERE a.municipality = '{1}' AND b.municipality = a.municipality AND a.created = '{4}'
        AND a.dx = 0 AND b.dx = 120));
'@ -f $values, $xalapa, $coatepec, $categories.noise, $start) | ConvertFrom-Json
    Assert ($testData.inserted -eq 36 -and [Math]::Abs($testData.geodesic120 - 120) -lt 0.5) 'Fixtures fuera de territorio o escala UTM inesperada.'

    $result = Get-Analysis 'clusters'
    Assert ($result.parameters.projectedSrid -eq 32614 -and $result.parameters.epsMeters -eq 150 -and
        $result.parameters.minPoints -eq 3) 'Proyeccion o parametros predeterminados incorrectos.'
    Assert ($result.metrics.incidentCount -eq 26 -and $result.metrics.clusterCount -eq 4 -and
        $result.metrics.clusteredIncidentCount -eq 25 -and $result.metrics.isolatedIncidentCount -eq 1 -and
        $result.isolatedIncidentIds[0] -eq $testData.noiseId) 'Agrupaciones, filtros publicos o ruido incorrectos.'
    $chain = $result.clusters | Where-Object { $_.properties.categoryCounts.PSObject.Properties[$categories.chain] }
    Assert ($chain.properties.incidentCount -eq 4 -and $chain.properties.statusCounts.Assigned -eq 3 -and
        $chain.properties.statusCounts.InProgress -eq 1 -and $chain.properties.ageDays.oldest -eq 31 -and
        $chain.properties.ageDays.mean -lt $chain.properties.ageDays.oldest -and
        $chain.properties.approximateAreaSquareMeters -gt 1000) 'La cadena, la extension o sus estadisticas son incorrectas.'
    $again = Get-Analysis 'clusters'
    Assert ((ConvertTo-Json $result -Depth 25 -Compress) -ceq (ConvertTo-Json $again -Depth 25 -Compress)) 'La salida para los mismos datos no es determinista.'
    Assert ((Get-Analysis 'clusters' @{ epsMeters = 119 }).metrics.isolatedIncidentCount -eq 5) 'Reducir eps debia separar la cadena.'
    Assert ((Get-Analysis 'clusters' @{ epsMeters = 121 }).metrics.clusterCount -eq 4) 'La cadena de 360 metros debia agruparse por conectividad.'
    Assert ((Get-Analysis 'clusters' @{ minPoints = 4 }).metrics.isolatedIncidentCount -eq 8) 'Aumentar minPoints debia convertir la cadena en ruido.'
    Assert ((Get-Analysis 'clusters' @{ municipalityId = $coatepec }).metrics.incidentCount -eq 3) 'La consulta mezclo municipios.'
    Assert ((Get-Analysis 'clusters' @{ categoryCode = $categories.chain }).metrics.incidentCount -eq 4) 'Filtro de categoria incorrecto.'
    Assert ((Get-Analysis 'clusters' @{ status = 'Resolved' }).metrics.incidentCount -eq 15) 'Filtro de estado incorrecto.'
    Assert ((Get-Analysis 'clusters' @{ from = '2003-01-02T00:00:00Z' }).metrics.incidentCount -eq 25) 'Filtro de tiempo incorrecto.'
    Assert ((Get-Analysis 'clusters' @{ to = '2003-01-31T18:00:00-06:00' }).metrics.incidentCount -eq 26) 'Normalizacion de zona horaria incorrecta.'
    foreach ($state in 'Pending', 'Rejected', 'Cancelled') {
        Assert ((Get-Analysis 'clusters' @{ status = $state }).metrics.incidentCount -eq 0) "Se expuso el estado $state."
        Assert ((Get-Analysis 'hotspots' @{ status = $state }).metrics.hotspotCount -eq 0) "Se incluyo $state en hotspots."
    }
    # Public analysis includes InReview. Keep its own date window so the original
    # density-chain and hotspot fixtures retain their independent expected counts.
    $review = Get-Analysis 'clusters' @{ status = 'InReview'; from = '2005-01-01T00:00:00Z'; to = '2005-02-01T00:00:00Z'; categoryCode = $categories.chain }
    Assert ($review.metrics.incidentCount -eq 1 -and $review.metrics.isolatedIncidentCount -eq 1 -and $review.metrics.clusterCount -eq 0) 'El analisis debe incluir el incidente en revision sin inventar un cluster.'
    $reviewHot = Get-Analysis 'hotspots' @{ status = 'InReview'; from = '2005-01-01T00:00:00Z'; to = '2005-02-01T00:00:00Z'; categoryCode = $categories.chain }
    Assert ($reviewHot.metrics.incidentCount -eq 1 -and $reviewHot.metrics.hotspotCount -eq 0) 'Un incidente en revision aislado no debe ser hotspot.'
    $inactiveId = [guid]::NewGuid().ToString()
    try {
        $inserted = Db (@'
WITH available AS (
    SELECT lpad(n::text, 3, '0') AS code FROM generate_series(999, 1, -1) AS n
    WHERE NOT EXISTS (SELECT 1 FROM municipalities WHERE "StateCode" = '30' AND "MunicipalityCode" = lpad(n::text, 3, '0'))
    LIMIT 1
), seeded AS (
    INSERT INTO municipalities ("Id","Name","StateCode","MunicipalityCode","Boundary","IsActive","CreatedAt")
    SELECT '{0}', 'Fixture DBSCAN', '30', code, "Boundary", false, now()
    FROM municipalities CROSS JOIN available WHERE "Id" = '{1}'
    RETURNING "Id"
)
SELECT "Id" FROM seeded;
'@ -f $inactiveId, $coatepec)
        Assert ($inserted -eq $inactiveId) 'No se creo el municipio temporal inactivo.'
        $null = Get-Analysis 'clusters' @{ municipalityId = $inactiveId } 404
        $null = Get-Analysis 'hotspots' @{ municipalityId = $inactiveId } 404
    }
    finally { $null = Db "DELETE FROM municipalities WHERE `"Id`" = '$inactiveId';" }
    $null = Get-Analysis 'clusters' @{ municipalityId = [guid]::NewGuid().ToString() } 404
    $empty = Get-Analysis 'clusters' @{ categoryCode = "absent-$suffix" }
    Assert ($empty.clusters.Count -eq 0 -and $empty.isolatedIncidentIds.Count -eq 0 -and $empty.metrics.incidentCount -eq 0) 'La coleccion vacia es incoherente.'
    $emptyDefault = Get-Analysis 'clusters' @{ from = $null; to = $null; categoryCode = "absent-$suffix" }
    Assert (([DateTimeOffset]$emptyDefault.parameters.to - [DateTimeOffset]$emptyDefault.parameters.from).TotalDays -eq 30) 'El periodo predeterminado debe ser de 30 dias.'
    $insufficient = Get-Analysis 'hotspots' @{ categoryCode = $categories.noise }
    Assert ($insufficient.hotspots.Count -eq 0 -and $insufficient.metrics.isolatedIncidentCount -eq 1 -and
        $insufficient.metrics.clusterCount -eq 0) 'Un incidente aislado produjo un hotspot.'
    $hot = Get-Analysis 'hotspots'
    Assert (($hot.hotspots.properties.level -join ',') -eq 'high,medium,low' -and $hot.metrics.hotspotCount -eq 3 -and
        $hot.hotspots[1].properties.predominantCategory -eq $categories.dense) 'Niveles, orden o desempate de categoria incorrectos.'
    $limited = Get-Analysis 'hotspots' @{ limit = 1 }
    Assert ($limited.metrics.hotspotCount -eq 3 -and $limited.metrics.returnedHotspotCount -eq 1 -and $limited.hotspots.Count -eq 1) 'El limite oculto la cobertura del analisis.'
    foreach ($resource in 'clusters','hotspots') {
        $geo = Get-Analysis $resource @{ format = 'geojson' }
        $feature = $geo.features[0]
        $point = $feature.geometry.coordinates[0][0]
        Assert ($geo.type -eq 'FeatureCollection' -and $feature.type -eq 'Feature' -and $feature.geometry.type -eq 'Polygon' -and
            $point[0] -lt -90 -and $point[1] -gt 15 -and $point[1] -lt 25 -and $feature.properties.municipalityId -eq $xalapa) 'GeoJSON u orden de coordenadas incorrecto.'
    }
    foreach ($patch in @(@{ municipalityId = $null }, @{ municipalityId = 'wrong' }, @{ epsMeters = 'NaN' },
        @{ epsMeters = 'Infinity' }, @{ epsMeters = 4 }, @{ epsMeters = 1001 }, @{ minPoints = 1 }, @{ minPoints = 31 },
        @{ minPoints = '3.5' }, @{ from = '2003-01-01' }, @{ to = '2003-01-10T00:00:00' }, @{ to = $start },
        @{ from = '2002-01-01T00:00:00Z' }, @{ status = 'unknown' }, @{ categoryCode = '*' }, @{ format = 'csv' })) {
        $null = Get-Analysis 'clusters' $patch 400
    }
    $null = Get-Analysis 'hotspots' @{ limit = 101 } 400
    $null = Get-Analysis 'hotspots' @{ limit = 0 } 400
    Write-Host 'OK: DBSCAN, cadena de densidad, ruido, filtros, GeoJSON, hotspots, orden y validacion.'

    $created = Db (@'
WITH anchors AS (
    SELECT "Id", "Boundary", ST_Transform(ST_PointOnSurface("Boundary"), 32614) AS anchor
    FROM municipalities WHERE "Id" = '{0}'
), samples AS (
    SELECT "Id", "Boundary", n,
        ST_Transform(ST_Translate(anchor, (n % 50) * 12, ((n / 50) % 48) * 12), 4326) AS point,
        TIMESTAMPTZ '2004-01-01T00:00:00Z' +
            CASE WHEN n >= 2400 THEN INTERVAL '1 day' + (n - 2400) * INTERVAL '1 minute' ELSE INTERVAL '0' END AS created
    FROM anchors CROSS JOIN generate_series(0, 3000) AS n
), seeded AS (
    INSERT INTO geo_incidents ("IncidentId","MunicipalityId","CategoryCode","Status","Location","CreatedAt","UpdatedAt","LastEventAt","HasStatusConflict")
    SELECT gen_random_uuid(), "Id", '{1}', 'Assigned', point, created, created, created, false
    FROM samples WHERE ST_Contains("Boundary", point)
    RETURNING 1
)
SELECT count(*) FROM seeded;
'@ -f $xalapa, $categories.large)
    Assert ($created -eq '3001') 'La rejilla de rendimiento debe quedar dentro de Xalapa.'
    $sample = @{ from = '2004-01-01T00:00:00Z'; to = '2004-01-02T00:00:00Z'; categoryCode = $categories.large
        epsMeters = 5; minPoints = 2 }
    $large = Get-Analysis 'clusters' $sample
    Assert ($large.metrics.isolatedIncidentCount -eq 2400 -and $large.metrics.clusterCount -eq 0) 'La rejilla dispersa debia quedar como ruido.'
    $denseSample = $sample.Clone()
    $denseSample.epsMeters = 1000
    $dense = Get-Analysis 'clusters' $denseSample
    Assert ($dense.metrics.clusterCount -eq 1 -and $dense.metrics.clusteredIncidentCount -eq 2400) 'La rejilla densa debia formar un cluster.'
    $sample.to = '2004-01-03T00:00:00Z'
    $over = Get-Analysis 'clusters' $sample 422
    Assert ($over.reason -eq 'analysis_input_limit' -and $over.maximumIncidents -eq 3000) 'Se permitio un analisis fuera del limite.'
    $null = Db 'ANALYZE public.geo_incidents;'
    $exactSql = Get-Content -Raw 'backend/services/geospatial-service/src/UrbanGo.Geospatial.Infrastructure/Persistence/ClusterAnalysis.sql'
    $params = @{ municipalityId = "'$xalapa'::uuid"; periodStart = "'2004-01-01T00:00:00Z'::timestamptz"
        periodEnd = "'2004-01-02T00:00:00Z'::timestamptz"; category = "'$($categories.large)'::text"; status = 'NULL::text'
        publicStatuses = "ARRAY['InReview','Assigned','InProgress','Resolved']::text[]"; probeLimit = '3001'
        epsMeters = '5::double precision'; minPoints = '2'; bufferMeters = '25::double precision' }
    foreach ($key in $params.Keys) { $exactSql = $exactSql.Replace("@$key", $params[$key]) }
    $plan = Db "EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) $exactSql;"
    Assert (($plan -join ' ') -match 'WindowAgg.*actual rows=2400') 'EXPLAIN no proceso la rejilla de prueba.'
    $plan | Where-Object { $_ -match 'Planning Time|Execution Time|Index.*geo_incidents' } | Write-Host
    # A selective time range without a category probes the combined index specifically.
    $indexSql = $exactSql.Replace("'$($categories.large)'::text", 'NULL::text')
    $indexSql = $indexSql.Replace("'2004-01-02T00:00:00Z'::timestamptz", "'2004-01-02T00:05:00Z'::timestamptz")
    $indexSql = $indexSql.Replace("'2004-01-01T00:00:00Z'::timestamptz", "'2004-01-02T00:00:00Z'::timestamptz")
    $indexPlan = Db "BEGIN; SET LOCAL enable_seqscan = off; EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) $indexSql; ROLLBACK;"
    $indexPlan | Where-Object { $_ -match 'Index.*geo_incidents' } | Write-Host
    Assert (($indexPlan -join ' ') -match 'IX_geo_incidents_MunicipalityId_CreatedAt') 'El plan no uso el indice municipal y temporal.'
    $excessSql = $exactSql.Replace("'2004-01-02T00:00:00Z'::timestamptz", "'2004-01-03T00:00:00Z'::timestamptz")
    $excessPlan = Db "EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) $excessSql;"
    Assert (($excessPlan -join ' ') -match 'CTE projected\s+->[^>]*actual rows=0') 'El limite debe impedir la proyeccion y DBSCAN.'
    Write-Host 'OK: 2400 puntos dispersos y densos, EXPLAIN ANALYZE e indice; exceso de 3000 rechazado.'

    if (!$OfflineBase) {
        $offlineArgs = @('--name', $offline, '--publish', "127.0.0.1:${OfflinePort}:8080", '-e', 'RabbitMq__ConsumeGeospatial=false',
            '-e', 'ConnectionStrings__Default=Host=127.0.0.1;Port=1;Database=geospatial_db;Timeout=1')
        docker compose run -d --rm --no-deps @offlineArgs geospatial-service | Out-Null
        Assert ($LASTEXITCODE -eq 0) 'No arranco la instancia aislada.'
        $offlineStarted = $true
        $OfflineBase = "http://localhost:$OfflinePort"
    }
    curl.exe -fs --retry 10 --retry-delay 1 --retry-all-errors --max-time 2 "$OfflineBase/health" | Out-Null
    Assert ($LASTEXITCODE -eq 0) 'La instancia aislada no respondio.'
    $null = Get-Analysis 'clusters' @{} 503 $OfflineBase
    $null = Get-Analysis 'hotspots' @{} 503 $OfflineBase
    Write-Host 'OK: PostgreSQL indisponible devuelve HTTP 503.'
}
finally {
    try {
        if ($seeded) {
            $quoted = ($categories.Values | ForEach-Object { "'$_'" }) -join ','
            $null = Db "DELETE FROM geo_incidents WHERE `"CategoryCode`" IN ($quoted) AND `"MunicipalityId`" IN ('$xalapa','$coatepec'); ANALYZE public.geo_incidents;"
            Assert ((Db $fingerprintSql) -eq $fingerprint) 'Los datos originales o el historial de migraciones cambiaron.'
            Write-Host 'OK: se retiraron las proyecciones temporales y se conservaron los datos originales.'
        }
    }
    finally {
        if ($offlineStarted) { docker stop $offline | Out-Null }
        Pop-Location
    }
}
