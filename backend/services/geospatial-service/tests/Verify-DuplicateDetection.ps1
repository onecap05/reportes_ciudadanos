$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../../../..')
$suffix = [guid]::NewGuid().ToString('N')
$api = "urbango-geo-dupes-$suffix"
$offline = "$api-offline"
$client = "$api-curl"
$route = '/internal/duplicates/candidates'
$ids = @{}
$reference = '2001-01-10T18:00:00Z'
$bulkCategory = "phase4-$suffix"
$containers = [Collections.Generic.List[string]]::new()
$savedToken = $env:Geospatial__InternalToken
$bytes = New-Object byte[] 32
$random = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $random.GetBytes($bytes) } finally { $random.Dispose() }
$token = ([BitConverter]::ToString($bytes)).Replace('-', '')
$seeded = $false

function Assert([bool]$Condition, [string]$Message) {
    if (!$Condition) { throw $Message }
}

function Db([string]$Sql) {
    $output = $Sql | docker compose exec -T postgres sh -c 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d geospatial_db'
    Assert ($LASTEXITCODE -eq 0) 'Falló una operación de PostgreSQL.'
    $output
}

function Start-TestApi([string]$Name, [switch]$Offline) {
    $settings = @('-e', 'RabbitMq__ConsumeGeospatial=false', '-e', 'Geospatial__InternalToken')
    if ($Offline) {
        $settings += @('-e', 'ConnectionStrings__Default=Host=127.0.0.1;Port=1;Database=geospatial_db;Timeout=1')
    }
    docker compose run -d --rm --no-deps --name $Name @settings geospatial-service | Out-Null
    Assert ($LASTEXITCODE -eq 0) "No arrancó $Name."
    $containers.Add($Name)
    docker exec $client curl -fsS --retry 8 --retry-delay 1 --retry-all-errors --max-time 2 "http://${Name}:8080/health" | Out-Null
    Assert ($LASTEXITCODE -eq 0) "No respondió /health en $Name."
}

function Request([string]$Url, [hashtable]$Body, [string]$Credential, [int]$Expected) {
    $config = @()
    if ($Credential) { $config += 'header = "X-UrbanGo-Geospatial-Token: ' + $Credential + '"' }
    if ($Body) {
        $json = (ConvertTo-Json -InputObject $Body -Compress).Replace('\','\\').Replace('"','\"')
        $config += 'header = "Content-Type: application/json"'
        $config += 'data-binary = "' + $json + '"'
    }
    $httpOptions = @('-sS', '--max-time', '15', '-w', '\n%{http_code}', $Url)
    $result = if ($config.Count) {
        @(($config -join "`n") | docker exec -i $client curl --config - @httpOptions)
    } else {
        @(docker exec $client curl @httpOptions)
    }
    $result = @($result)
    Assert ($LASTEXITCODE -eq 0 -and $result[-1] -eq "$Expected") "Se esperaba HTTP $Expected para $Url. Resultado $($result[-1])."
    if ($result.Count -gt 1 -and $result[0]) { ($result[0..($result.Count - 2)] -join "`n") | ConvertFrom-Json }
}

function Search([hashtable]$Fields = @{}, [int]$Expected = 200, [string]$Name = $api) {
    $body = $requestBody.Clone()
    foreach ($key in $Fields.Keys) { $body[$key] = $Fields[$key] }
    Request "http://${Name}:8080$route" $body $token $Expected
}

function Row($Name, $Category, $Status, $AgeDays, $Meters, $Conflict = 'false') {
    $ids[$Name] = [guid]::NewGuid().ToString()
    "('$($ids[$Name])'::uuid,'$Category','$Status',$AgeDays,$Meters,$Conflict)"
}

$fingerprintSql = @'
SELECT md5(concat_ws('|',
  (SELECT string_agg(row_to_json(m)::text, ',' ORDER BY "Id") FROM municipalities m),
  (SELECT string_agg(row_to_json(i)::text, ',' ORDER BY "IncidentId") FROM geo_incidents i),
  (SELECT string_agg(row_to_json(e)::text, ',' ORDER BY "EventId") FROM geo_incident_inbox e)));
'@

try {
    $env:Geospatial__InternalToken = $token
    $postgres = docker compose ps -q postgres
    Assert ($LASTEXITCODE -eq 0 -and [bool]$postgres) 'PostgreSQL debe estar en ejecución.'
    $network = docker inspect --format '{{range $name, $value := .NetworkSettings.Networks}}{{$name}}{{end}}' $postgres
    Assert ($LASTEXITCODE -eq 0 -and [bool]$network) 'No se encontró la red interna de Compose.'
    docker run -d --rm --network $network --name $client --entrypoint sleep curlimages/curl:8.17.0 600 | Out-Null
    Assert ($LASTEXITCODE -eq 0) 'Falló el cliente HTTP de prueba en la red interna.'
    $containers.Add($client)
    Start-TestApi $api
    $fingerprint = Db $fingerprintSql
    $data = Db @'
SELECT json_object_agg("MunicipalityCode", json_build_object('id', "Id", 'active', "IsActive",
      'latitude', ST_Y(ST_PointOnSurface("Boundary")), 'longitude', ST_X(ST_PointOnSurface("Boundary"))))
FROM municipalities WHERE "StateCode" = '30' AND "MunicipalityCode" IN ('087','038');
'@ | ConvertFrom-Json
    $xalapa = $data.'087'
    $coatepec = $data.'038'
    Assert ($xalapa.active -and $coatepec.active) 'Se requieren Xalapa y Coatepec activos para la prueba.'
    $requestBody = @{ latitude = $xalapa.latitude; longitude = $xalapa.longitude
        municipalityId = $xalapa.id; categoryCode = 'pothole'; referenceTime = $reference; limit = 10 }

    $internal = "http://${api}:8080$route"
    $null = Request $internal $requestBody '' 401
    $null = Request $internal $requestBody ('f' * 64) 401
    $null = Request "http://api-gateway:8080/api/geo$route" $requestBody $token 404
    $null = Request "http://api-gateway:8080/api/geo/INTERNAL/duplicates/candidates/" $requestBody $token 404

    $fixture = @(
        (Row first 'pothole' 'Pending' 1 3)
        (Row tied 'pothole' 'InReview' 1 3)
        (Row second 'pothole' 'InReview' 15 1)
        (Row medium 'pothole' 'Assigned' 15 17)
        (Row low 'pothole' 'InProgress' 21 21)
        (Row belowThreshold 'pothole' 'Pending' 29 34)
        (Row distant 'pothole' 'Pending' 0 80)
        (Row old 'pothole' 'Pending' 31 0)
        (Row future 'pothole' 'Pending' -1 0)
        (Row resolved 'pothole' 'Resolved' 0 0)
        (Row rejected 'pothole' 'Rejected' 0 0)
        (Row cancelled 'pothole' 'Cancelled' 0 0)
        (Row conflict 'pothole' 'Pending' 0 0 'true')
        (Row different 'waste' 'Assigned' 0 1)
        (Row outage 'power-outage' 'Assigned' 0 100)
        (Row light 'street-lighting' 'Assigned' 0 100)
        (1..27 | ForEach-Object { Row "bulk$_" $bulkCategory 'Pending' 0 0 })
    ) -join ",`n"
    $sql = @'
WITH fixture(id, category, status, age_days, meters, conflict) AS (VALUES {0}),
anchor AS (SELECT "Id", "Boundary", ST_PointOnSurface("Boundary") AS point FROM municipalities WHERE "Id" = '{1}'),
locations AS (
  SELECT fixture.*, "Id" AS municipality, "Boundary",
    ST_Project(point::geography, meters, pi()/2)::geometry AS position,
    '{2}'::timestamptz - age_days * interval '1 day' AS created
  FROM fixture CROSS JOIN anchor
)
INSERT INTO geo_incidents ("IncidentId","MunicipalityId","CategoryCode","Status","Location","CreatedAt","UpdatedAt","LastEventAt","HasStatusConflict")
SELECT id, municipality, category, status, position, created, created, created, conflict
FROM locations WHERE ST_Contains("Boundary", position)
RETURNING "IncidentId";
'@ -f $fixture, $xalapa.id, $reference
    $seeded = $true
    $inserted = @(Db $sql)
    Assert ($inserted.Count -eq $ids.Count) 'Los puntos de prueba deben estar estrictamente dentro de Xalapa.'

    $hits = (Search).candidates
    $expected = @(@($ids.first, $ids.tied) | Sort-Object) + @($ids.second, $ids.medium, $ids.low)
    Assert (($hits.incidentId -join ',') -eq ($expected -join ',')) 'Orden, elegibilidad o desempate incorrecto.'
    Assert ($hits[0].score -eq 96 -and $hits[1].score -eq 96 -and [Math]::Abs($hits[0].distanceMeters - 3) -lt 0.1) 'Puntuación o distancia incorrecta.'
    Assert ($hits[0].confidence -eq 'high' -and $hits[3].confidence -eq 'medium' -and $hits[4].confidence -eq 'low') 'Niveles incorrectos.'
    Assert ($hits[2].incidentId -eq $ids.second -and $hits[2].distanceMeters -lt $hits[0].distanceMeters -and
        'recent_incident' -in $hits[0].reasons -and 'recent_incident' -notin $hits[2].reasons) 'La explicación o el orden por puntuación no coincide.'
    $limited = (Search @{ excludeIncidentId = $hits[0].incidentId; limit = 1 }).candidates
    Assert ($limited.Count -eq 1 -and $limited[0].incidentId -eq $hits[1].incidentId) 'Falló exclusión o límite.'
    Assert ((Search @{ categoryCode = $bulkCategory; limit = 25 }).candidates.Count -eq 25) 'No se respetó el límite máximo.'
    Assert ((Search @{ categoryCode = $bulkCategory; limit = $null }).candidates.Count -eq 10) 'No se aplicó el límite por defecto.'
    Assert ((Search @{ categoryCode = 'street-lighting' }).candidates.Count -eq 0) 'Se aplicó un radio incorrecto al alumbrado.'
    Assert ((Search @{ categoryCode = 'power-outage' }).candidates[0].incidentId -eq $ids.outage) 'Se aplicó un radio incorrecto a fallas eléctricas.'
    Assert ((Search @{ categoryCode = "absent-$suffix" }).candidates.Count -eq 0) 'Un resultado vacío devolvió candidatos.'
    # The current map includes Pending and InReview as well as Assigned/InProgress.
    # Validate visibility by fixture ID, not the number of unrelated records in the database.
    $bounds = "http://api-gateway:8080/api/geo/incidents/in-bounds?south=19.2&west=-97.2&north=19.8&east=-96.6&municipalityId=$($xalapa.id)&limit=100"
    $visibleByStatus = @{
        Pending = @($ids.first, $ids.belowThreshold, $ids.distant, $ids.old, $ids.future)
        InReview = @($ids.tied, $ids.second)
        Assigned = @($ids.medium)
        InProgress = @($ids.low)
    }
    foreach ($status in $visibleByStatus.Keys) {
        $public = Request "$bounds&categoryCode=pothole&status=$status" $null '' 200
        foreach ($visible in $visibleByStatus[$status]) {
            Assert ($visible -in $public.items.incidentId) "El mapa publico omitio el incidente de prueba $visible ($status)."
        }
        foreach ($item in @($public.items)) {
            Assert ($item.status -eq $status) "El mapa publico no respeto el filtro $status."
        }
    }
    $public = Request "$bounds&categoryCode=pothole" $null '' 200
    foreach ($hidden in @($ids.conflict, $ids.rejected, $ids.cancelled, $ids.resolved)) {
        Assert ($hidden -notin $public.items.incidentId) 'Una proyeccion cerrada o conflictiva aparecio en el mapa publico.'
    }
    foreach ($status in 'Resolved', 'Rejected', 'Cancelled') {
        $closed = Request "$bounds&categoryCode=pothole&status=$status" $null '' 200
        Assert ($closed.items.Count -eq 0) "El mapa publico incluyo el estado cerrado $status."
    }
    foreach ($patch in @(@{ latitude = 91 }, @{ longitude = -181 }, @{ longitude = '0' }, @{ latitude = $null },
        @{ limit = 26 }, @{ limit = 0 }, @{ referenceTime = '2001-01-10T18:00:00' }, @{ referenceTime = $null },
        @{ referenceTime = '9999-12-31T23:59:59.9999999Z' },
        @{ municipalityId = [guid]::Empty.ToString() }, @{ excludeIncidentId = 'invalid' }, @{ categoryCode = '' })) {
        $null = Search $patch 400
    }
    $null = Search @{ categoryCode = ('a' * 4200) } 413
    Assert ((Search @{ municipalityId = $coatepec.id } 409).reason -eq 'municipality_mismatch') 'No se comprobó el municipio declarado.'
    Assert ((Search @{ latitude = 0; longitude = 0 } 422).reason -eq 'outside_coverage') 'Se aceptó una ubicación sin cobertura.'
    $territory = Db (Get-Content -Raw (Join-Path $PSScriptRoot 'Location-Fixtures.sql')) | ConvertFrom-Json
    $shared = $territory.shared.body | ConvertFrom-Json
    Assert ((Search @{ latitude = $shared.latitude; longitude = $shared.longitude } 409).reason -eq 'ambiguous_territory') 'Se aceptó una frontera ambigua.'
    $change = 'UPDATE municipalities SET "IsActive" = {0} WHERE "Id" = ''{1}''::uuid;'
    try {
        $null = Db ($change -f 'false', $coatepec.id)
        $inactive = Search @{ municipalityId = $coatepec.id; latitude = $coatepec.latitude; longitude = $coatepec.longitude } 422
        Assert ($inactive.reason -eq 'inactive_municipality') 'Se aceptó un municipio inactivo.'
    }
    finally { $null = Db ($change -f 'true', $coatepec.id) }
    Start-TestApi $offline -Offline
    Assert ((Search @{} 503 $offline).status -eq 503) 'No se manejó la caída de PostgreSQL.'

    $planSql = @'
BEGIN;
SET LOCAL enable_seqscan = off;
EXPLAIN (COSTS OFF)
SELECT ST_Distance("LocationGeography", center)
FROM geo_incidents, (SELECT ST_SetSRID(ST_MakePoint({0}, {1}), 4326)::geography AS center) reference
WHERE ST_DWithin("LocationGeography", center, 35);
ROLLBACK;
'@
    $culture = [Globalization.CultureInfo]::InvariantCulture
    $plan = Db ($planSql -f $xalapa.longitude.ToString($culture), $xalapa.latitude.ToString($culture))
    Assert (($plan -join ' ') -match 'IX_geo_incidents_LocationGeography') 'El plan espacial no usó GiST.'
    $actualQuery = & {
        $ErrorActionPreference = 'Continue'
        docker logs $api 2>$null | Out-String
    }
    Assert ($actualQuery -match 'ST_DWithin' -and $actualQuery -match 'ST_Distance' -and
        $actualQuery -match 'ORDER BY .*floor|ORDER BY "Score"') 'No se comprobó la clasificación espacial en PostgreSQL.'
    Write-Host 'OK: seguridad, territorio, selección, puntuación, orden, GiST, visibilidad pública y error de PostgreSQL.'
}
finally {
    try {
        if ($seeded) {
            $quoted = ($ids.Values | ForEach-Object { "'$_'" }) -join ','
            $null = Db "DELETE FROM geo_incidents WHERE `"IncidentId`" IN ($quoted);"
            Assert ((Db $fingerprintSql) -eq $fingerprint) 'Los datos originales cambiaron durante la prueba.'
            Write-Host 'OK: se retiraron las proyecciones temporales y se conservaron los datos originales.'
        }
    }
    finally {
        foreach ($container in $containers) { docker stop $container | Out-Null }
        $env:Geospatial__InternalToken = $savedToken
        Pop-Location
    }
}
