param([string]$Gateway = 'http://localhost:8080', [string]$RabbitManagement = 'http://localhost:15672')

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../../../..')
$root = (Get-Location).Path
$suffix = [guid]::NewGuid().ToString('N')
$queue = "urbango.geospatial.test.$suffix"
$exchange = "$queue.events"
$worker = "urbango-geo-test-$suffix"
$folder = Join-Path ([IO.Path]::GetTempPath()) $worker
$ids = @(1..7 | ForEach-Object { [guid]::NewGuid() })
$a, $b, $c, $hidden, $bad, $retry, $conflict = $ids
$cat = "pothole-$suffix"
$other = "waste-$suffix"
$sqlIds = ($ids | ForEach-Object { "'$_'" }) -join ','
$api = "$Gateway/api/geo/incidents"
$since = [DateTimeOffset]::UtcNow.AddMinutes(-2)
$job = $null
$headers = $null
$started = $false
$seeded = $false

function Assert($Condition, [string]$Message) {
    if (!$Condition) { throw $Message }
}

function Db([string]$Sql) {
    $rows = $Sql | docker compose exec -T postgres sh -c 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d geospatial_db'
    Assert ($LASTEXITCODE -eq 0) 'Falló una consulta de PostgreSQL.'
    $rows
}

function Wait-For([string]$Message, [scriptblock]$Condition) {
    $deadline = (Get-Date).AddSeconds(55)
    do {
        if (& $Condition) { return }
        Start-Sleep -Milliseconds 600
    } while ((Get-Date) -lt $deadline)
    throw $Message
}

function Message($Key, $Incident, $Municipality, $Offset, [hashtable]$Fields) {
    $payload = @{ eventId = [guid]::NewGuid(); incidentId = $Incident; municipalityId = $Municipality
        occurredAt = $since.AddSeconds($Offset).ToString('O') }
    foreach ($keyName in $Fields.Keys) { $payload[$keyName] = $Fields[$keyName] }
    @{ routingKey = $Key; payload = $payload }
}

function Created($Incident, $Point, $Category) {
    Message 'incident.created.v1' $Incident $Point.id 0 @{
        categoryCode = $Category; latitude = $Point.lat; longitude = $Point.lon }
}

function Changed($Incident, $Municipality, $Offset, $Status) {
    Message 'incident.status-changed.v1' $Incident $Municipality $Offset @{
        previousStatus = 'Pending'; newStatus = $Status }
}

function Publish($Messages) {
    $json = ConvertTo-Json -InputObject @($Messages) -Depth 8
    [IO.File]::WriteAllText((Join-Path $folder 'messages.json'), $json, [Text.UTF8Encoding]::new($false))
    docker compose run --rm --no-deps --volume "${folder}:/fixtures:ro" -e "RabbitMq__IncidentExchange=$exchange" -e "RabbitMq__GeospatialQueue=$queue" geospatial-service publish-test-events /fixtures/messages.json
    Assert ($LASTEXITCODE -eq 0) 'Falló la publicación confirmada de eventos.'
}

function Broker($Method, $Path) {
    Invoke-RestMethod -Method $Method -Uri "$RabbitManagement/api/$Path" -Headers $headers
}

function Connection {
    $connections = Broker Get 'connections'
    $connections | Where-Object { $_.client_properties.connection_name -eq $queue } | Select-Object -First 1
}

function Get-Status($Path) {
    try { [int](Invoke-WebRequest -UseBasicParsing "$api/$Path").StatusCode }
    catch { if (!$_.Exception.Response) { throw }; [int]$_.Exception.Response.StatusCode }
}

function Get-WorkerLogs {
    $ErrorActionPreference = 'Continue'
    docker logs --tail 120 $worker 2>&1 | Out-String
}

$fingerprintSql = @'
SELECT md5(string_agg("Id"::text || "IsActive"::text || encode(ST_AsEWKB("Boundary"),'hex'), ',' ORDER BY "Id"))
FROM municipalities;
'@

try {
    $username = docker compose exec -T rabbitmq printenv RABBITMQ_DEFAULT_USER
    $password = docker compose exec -T rabbitmq printenv RABBITMQ_DEFAULT_PASS
    $token = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("${username}:$password"))
    $headers = @{ Authorization = "Basic $token" }
    $null = Broker Get 'overview'
    $fingerprint = Db $fingerprintSql
    $indexes = (Db @'
SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'geo_incidents' AND indexdef LIKE '%USING gist%';
'@)
    Assert ('IX_geo_incidents_Location' -in $indexes -and 'IX_geo_incidents_LocationGeography' -in $indexes) 'Faltan los índices espaciales GiST.'
    $anchors = Db @'
WITH anchor AS (
    SELECT "Id" AS id, "MunicipalityCode" AS code, "Boundary" AS boundary, ST_PointOnSurface("Boundary") AS point
    FROM municipalities WHERE "IsActive" AND "StateCode" = '30' AND "MunicipalityCode" IN ('087','038')
), points AS (
    SELECT id, code, point FROM anchor
    UNION ALL
    SELECT id, 'offset', projected FROM anchor
    CROSS JOIN LATERAL (SELECT ST_Project(point::geography, 120, pi()/2)::geometry AS projected) AS p
    WHERE code = '087' AND ST_Contains(boundary, projected)
)
SELECT json_agg(json_build_object('id', id, 'code', code, 'lat', ST_Y(point), 'lon', ST_X(point))) FROM points;
'@ | ConvertFrom-Json
    $xalapa = $anchors | Where-Object code -eq '087'
    $coatepec = $anchors | Where-Object code -eq '038'
    $offset = $anchors | Where-Object code -eq 'offset'
    Assert ($xalapa -and $coatepec -and $offset) 'Se requieren ambos municipios activos y dos puntos interiores en Xalapa.'
    $null = New-Item -ItemType Directory -Path $folder
    docker compose run -d --rm --no-deps --name $worker -e "RabbitMq__IncidentExchange=$exchange" -e "RabbitMq__GeospatialQueue=$queue" geospatial-service
    Assert ($LASTEXITCODE -eq 0) 'No arrancó el consumidor de pruebas.'
    $started = $true
    Wait-For 'RabbitMQ no registró el consumidor.' { (Connection) -ne $null }
    $null = Broker Get "queues/%2F/$queue"
    $seeded = $true
    $analytics = "$Gateway/api/geo/clusters?municipalityId=$($xalapa.id)&categoryCode=$cat"
    Assert ((Invoke-RestMethod $analytics).metrics.incidentCount -eq 0) 'El análisis empezó con proyecciones de prueba previas.'

    $resolved = Message 'incident.resolved.v1' $a $xalapa.id 20 @{}
    $earlyState = Changed $a $xalapa.id 5 'Assigned'
    Publish @($earlyState; $resolved)
    Wait-For 'El inbox no guardó el evento anterior a la creación.' {
        (Db "SELECT count(*) FROM geo_incident_inbox WHERE `"IncidentId`" = '$a'") -eq '2'
    }
    Assert ((Db "SELECT count(*) FROM geo_incidents WHERE `"IncidentId`" = '$a'") -eq '0') 'Se creó una proyección sin evento de creación.'
    $created = Created $a $xalapa $cat
    $reused = Created $a $xalapa $other
    $reused.payload.eventId = $created.payload.eventId
    $wrong = Created $bad $xalapa $cat
    $wrong.payload.municipalityId = $coatepec.id
    $missing = Created $bad $xalapa $cat
    $missing.payload.Remove('latitude')
    $emptyId = Created $bad $xalapa $cat
    $emptyId.payload.eventId = [guid]::Empty
    Publish @(
        $created; $created; $resolved; (Changed $a $xalapa.id 10 'Rejected')
        (Created $b $offset $other); (Changed $b $xalapa.id 10 'Assigned')
        (Changed $b $xalapa.id 11 'InReview')
        (Created $c $coatepec $cat); (Changed $c $coatepec.id 10 'InProgress')
        (Created $hidden $xalapa $cat); (Changed $hidden $xalapa.id 10 'Rejected')
        (Created $conflict $xalapa $cat); (Changed $conflict $xalapa.id 10 'Assigned')
        (Changed $conflict $xalapa.id 10 'Rejected'); $wrong; $missing; $emptyId; $reused
    )
    Wait-For 'Los mensajes inválidos no llegaron a la cola de descarte.' {
        (Broker Get "queues/%2F/$queue.dead").messages -eq 4
    }
    Assert ((Db "SELECT count(*) FROM geo_incident_inbox WHERE `"IncidentId`" = '$a'") -eq '4') 'No se deduplicaron los eventos.'
    Assert ((Db "SELECT count(*) FROM geo_incidents WHERE `"IncidentId`" = '$bad'") -eq '0') 'Se proyectó un mensaje inválido.'
    Assert ((Db "SELECT `"HasStatusConflict`" FROM geo_incidents WHERE `"IncidentId`" = '$conflict'") -eq 't') 'No se registró el empate de estados.'

    $lat = $xalapa.lat.ToString([Globalization.CultureInfo]::InvariantCulture)
    $lon = $xalapa.lon.ToString([Globalization.CultureInfo]::InvariantCulture)
    $near = "$api/nearby?latitude=$lat&longitude=$lon"
    $hits = (Invoke-RestMethod "$near&radiusMeters=140&municipalityId=$($xalapa.id)").items |
        Where-Object { $_.incidentId -in @("$a", "$b") }
    Assert (@($hits).Count -eq 2 -and $hits[0].incidentId -eq "$a" -and $hits[0].status -eq 'Resolved' -and
        $hits[1].incidentId -eq "$b" -and $hits[1].status -eq 'InReview') 'Orden, estado o publicación de revisión municipal incorrectos.'
    Assert ($hits[0].distanceMeters -lt 1 -and [Math]::Abs($hits[1].distanceMeters - 120) -lt 2) 'Distancias incorrectas.'
    Assert (@((Invoke-RestMethod "$near&radiusMeters=100&categoryCode=$other").items).Count -eq 0) 'El filtro de distancia devolvió un punto lejano.'
    $area = "$api/in-bounds?south=19.2&west=-97.2&north=19.8&east=-96.6&categoryCode=$cat"
    $all = (Invoke-RestMethod $area).items
    Assert (@($all).Count -eq 2 -and "$a" -in $all.incidentId -and "$c" -in $all.incidentId) 'Área o visibilidad incorrectas.'
    $filtered = (Invoke-RestMethod "$area&municipalityId=$($coatepec.id)&status=InProgress").items
    Assert (@($filtered).Count -eq 1 -and $filtered[0].incidentId -eq "$c") 'Falló el filtro de municipio, categoría o estado.'
    Assert (@((Invoke-RestMethod "$area&status=Rejected").items).Count -eq 0) 'Se expuso un estado privado.'
    $first = Invoke-RestMethod "$area&limit=1"
    Assert ($first.nextCursor -and $first.items.Count -eq 1) 'Falta una página o su cursor.'
    $second = Invoke-RestMethod "$area&limit=1&after=$($first.nextCursor)"
    Assert ($second.items.Count -eq 1 -and $first.items[0].incidentId -ne $second.items[0].incidentId -and !$second.nextCursor) 'Cursor incorrecto.'
    $response = Invoke-WebRequest -UseBasicParsing "$area&status=Resolved&format=geojson"
    $content = $response.Content
    if ($content -is [byte[]]) { $content = [Text.Encoding]::UTF8.GetString($content) }
    $geo = $content | ConvertFrom-Json
    Assert ($response.Headers['Content-Type'] -like 'application/geo+json*' -and $geo.type -eq 'FeatureCollection' -and $geo.features.Count -eq 1) 'GeoJSON inválido.'
    $feature = $geo.features[0]
    Assert ($feature.type -eq 'Feature' -and $feature.geometry.type -eq 'Point' -and
        $feature.properties.incidentId -eq "$a" -and $feature.geometry.coordinates[0] -eq $xalapa.lon -and
        $feature.geometry.coordinates[1] -eq $xalapa.lat) 'Point, orden o propiedades GeoJSON incorrectos.'
    $fresh = Invoke-RestMethod $analytics
    Assert ($fresh.metrics.incidentCount -eq 1 -and $fresh.metrics.isolatedIncidentCount -eq 1 -and
        $fresh.isolatedIncidentIds[0] -eq "$a") 'El análisis no reflejó los eventos recibidos o incluyó estados privados.'
    Write-Host 'OK: el análisis se actualizó a partir de eventos de RabbitMQ.'
    foreach ($path in @('nearby?latitude=NaN&longitude=0&radiusMeters=10', 'nearby?latitude=0&longitude=181&radiusMeters=10',
        'nearby?latitude=0&longitude=0&radiusMeters=50001', 'nearby?latitude=0&longitude=0&radiusMeters=0',
        'nearby?longitude=0&radiusMeters=10', 'nearby?latitude=0&longitude=0&radiusMeters=10&limit=101',
        'in-bounds?south=19&west=179&north=20&east=-179', 'in-bounds?south=19&west=-98&north=18&east=-96',
        'in-bounds?south=19&west=-98&north=20&east=-96&after=invalid')) {
        Assert ((Get-Status $path) -eq 400) "Se esperaba HTTP 400 para $path."
    }
    Write-Host 'OK: proyección, idempotencia, desorden, mensajes inválidos, consultas y GeoJSON.'

    $oldConnection = Connection
    $null = Broker Delete "connections/$([Uri]::EscapeDataString($oldConnection.name))"
    Wait-For 'El consumidor no se reconectó a RabbitMQ.' {
        $newConnection = Connection
        $newConnection -and $newConnection.name -ne $oldConnection.name
    }
    $key = "hashtextextended('geo-incident:$retry', 0)"
    $job = Start-Job -ArgumentList $root, "BEGIN; SELECT pg_advisory_xact_lock($key); SELECT pg_sleep(17); COMMIT;" -ScriptBlock {
        param($Repo, $Sql)
        Set-Location $Repo
        $Sql | docker compose exec -T postgres sh -c 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d geospatial_db'
    }
    Wait-For 'No se pudo simular el bloqueo temporal de PostgreSQL.' { (Db "SELECT pg_try_advisory_xact_lock($key)") -eq 'f' }
    $retried = Created $retry $xalapa $other
    Publish @($retried)
    Wait-For 'No se recuperó la proyección después del bloqueo.' {
        (Db "SELECT count(*) FROM geo_incidents WHERE `"IncidentId`" = '$retry'") -eq '1'
    }
    $logs = Get-WorkerLogs
    Assert ($logs -match "Evento $($retried.payload.eventId), intento") 'No se observó un reintento de PostgreSQL.'
    $pending = (Invoke-RestMethod "$near&radiusMeters=200&status=Pending&categoryCode=$other").items
    Assert (@($pending).Count -eq 1 -and $pending[0].incidentId -eq "$retry") 'No se publicó el incidente pendiente validado.'
    $rejected = (Invoke-RestMethod "$near&radiusMeters=200&status=Rejected&categoryCode=$cat").items
    Assert (@($rejected).Count -eq 0) 'Se expuso un incidente rechazado.'
    Assert ((Db $fingerprintSql) -eq $fingerprint) 'Cambió el estado o la geometría de los municipios.'
    Write-Host 'OK: reconexión de RabbitMQ, reintento de PostgreSQL y municipios sin cambios.'
}
catch {
    if ($started) { Write-Host (Get-WorkerLogs) }
    throw
}
finally {
    try {
        if ($job) { $null = Wait-Job $job -Timeout 25; Remove-Job $job -Force }
        if ($started) { docker stop $worker | Out-Null }
        if ($started -and $headers) {
            foreach ($path in @("queues/%2F/$queue", "queues/%2F/$queue.dead", "exchanges/%2F/$exchange")) {
                try { $null = Broker Delete $path }
                catch { if (!$_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 404) { Write-Warning $_ } }
            }
        }
        if ($seeded) {
            $null = Db "BEGIN; DELETE FROM geo_incident_inbox WHERE `"IncidentId`" IN ($sqlIds); DELETE FROM geo_incidents WHERE `"IncidentId`" IN ($sqlIds); COMMIT;"
        }
        if (Test-Path -LiteralPath (Join-Path $folder 'messages.json')) {
            Remove-Item -LiteralPath (Join-Path $folder 'messages.json')
        }
        if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder }
    }
    finally { Pop-Location }
}
