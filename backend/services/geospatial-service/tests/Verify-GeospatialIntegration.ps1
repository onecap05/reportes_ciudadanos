param([string]$Gateway = 'http://localhost:8080', [string]$RabbitManagement = 'http://localhost:15672')

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../../../..')
$suffix = [Guid]::NewGuid().ToString('N')
$queue = "urbango.geospatial.test.$suffix"
$exchange = "$queue.events"
$worker = "urbango-geo-integration-$suffix"
$category = "integration-$suffix"
$ids = @(1..4 | ForEach-Object { [Guid]::NewGuid().ToString() })
$sqlIds = ($ids | ForEach-Object { "'$_'" }) -join ','
$api = "$Gateway/api/geo"
$time = [DateTimeOffset]::UtcNow.AddMinutes(-3)
$since = [DateTimeOffset]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
$workerStarted = $false
$culture = [Globalization.CultureInfo]::InvariantCulture
$municipalFingerprint = 'SELECT md5(string_agg(row_to_json(m)::text,'','' ORDER BY m."Id")) FROM municipalities m;'

function Assert($Condition, [string]$Message) { if (!$Condition) { throw $Message } }

function Db([string]$Sql) {
    $result = $Sql | docker compose exec -T postgres sh -c 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d geospatial_db'
    Assert ($LASTEXITCODE -eq 0) 'Fallo una consulta de PostgreSQL.'
    $result
}

function Wait-For([string]$Message, [scriptblock]$Condition) {
    $deadline = (Get-Date).AddSeconds(55)
    do {
        if (& $Condition) { return }
        Start-Sleep -Milliseconds 600
    } while ((Get-Date) -lt $deadline)
    throw $Message
}

function Broker($Method, $Path, $Body) {
    $options = @{ Method = $Method; Uri = "$RabbitManagement/api/$Path"; Headers = $headers; TimeoutSec = 12 }
    if ($Body) { $options.ContentType = 'application/json'; $options.Body = ConvertTo-Json -InputObject $Body -Depth 8 -Compress }
    Invoke-RestMethod @options
}

function Publish($Route, $Payload) {
    $message = @{ routing_key = $Route; payload_encoding = 'string'
        properties = @{ content_type = 'application/json'; delivery_mode = 2 }
        payload = (ConvertTo-Json -InputObject $Payload -Compress) }
    Assert ((Broker Post "exchanges/%2F/$exchange/publish" $message).routed) 'RabbitMQ no enruto el evento sintetico.'
}

function Internal-Request($Url, $Payload, [string]$Token, [int]$Expected) {
    $json = (ConvertTo-Json -InputObject $Payload -Compress).Replace('\','\\').Replace('"','\"')
    $config = @('header = "Content-Type: application/json"', ('data-binary = "' + $json + '"'))
    if ($Token) { $config += 'header = "X-UrbanGo-Geospatial-Token: ' + $Token + '"' }
    $options = @('--config','-','-sS','--max-time','15','-w','\n%{http_code}',$Url)
    $result = @(($config -join "`n") | docker run --rm -i --network $network curlimages/curl:8.17.0 @options)
    Assert ($LASTEXITCODE -eq 0 -and $result[-1] -eq "$Expected") "HTTP esperado $Expected para $Url, recibido $($result[-1])."
    $content = ($result[0..($result.Count - 2)] -join "`n")
    Assert (!$content.Contains($secret)) 'La respuesta incluyo la credencial interna.'
    if ($content) { $content | ConvertFrom-Json }
}

function Public-Json($Path) { Invoke-RestMethod "$api/$Path" -TimeoutSec 15 }

function GeoJson($Path) {
    $response = Invoke-WebRequest -UseBasicParsing "$api/$Path" -TimeoutSec 15
    Assert ($response.Headers['Content-Type'] -like 'application/geo+json*') 'Content-Type GeoJSON incorrecto.'
    $content = $response.Content
    if ($content -is [byte[]]) { $content = [Text.Encoding]::UTF8.GetString($content) }
    $content | ConvertFrom-Json
}

function Connection($Name) {
    $connections = Broker Get 'connections'
    $connections | Where-Object { $_.client_properties.connection_name -eq $Name } | Select-Object -First 1
}

try {
    $fingerprint = Db $municipalFingerprint
    $account = docker compose exec -T rabbitmq printenv RABBITMQ_DEFAULT_USER
    $password = docker compose exec -T rabbitmq printenv RABBITMQ_DEFAULT_PASS
    Assert ($LASTEXITCODE -eq 0 -and $account -and $password) 'RabbitMQ local no disponible.'
    $headers = @{ Authorization = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("${account}:$password")) }
    $secret = docker compose exec -T geospatial-service printenv Geospatial__InternalToken
    Assert ($LASTEXITCODE -eq 0 -and $secret -match '^[a-zA-Z0-9_-]{32,128}$') 'Falta la credencial interna en el Geospatial de Compose.'
    $network = docker inspect --format '{{range $name, $value := .NetworkSettings.Networks}}{{$name}}{{end}}' urbango-geospatial-service-1
    Assert ($LASTEXITCODE -eq 0 -and $network) 'No se encontro la red de Compose.'
    $xalapa = (Public-Json 'municipalities') | Where-Object { $_.stateCode -eq '30' -and $_.municipalityCode -eq '087' }
    Assert ($xalapa.isActive -and $xalapa.id) 'Se requiere Xalapa activo e importado.'
    $municipality = $xalapa.id
    $boundary = GeoJson "municipalities/$municipality/boundary"
    Assert ($boundary.type -eq 'Feature' -and $boundary.geometry.type -eq 'MultiPolygon' -and
        $boundary.id -eq $municipality -and $boundary.properties.municipalityCode -eq '087') 'Contrato de limite municipal incorrecto.'
    $points = Db (@'
WITH anchor AS (
    SELECT "Boundary" AS boundary, ST_PointOnSurface("Boundary") AS point FROM municipalities WHERE "Id" = '{0}'
), positions AS (
    SELECT n, boundary, ST_Project(point::geography, n * 5, pi()/2)::geometry AS p
    FROM anchor CROSS JOIN generate_series(0,3) AS n
)
SELECT json_agg(json_build_object('latitude',ST_Y(p),'longitude',ST_X(p)) ORDER BY n)
FROM positions WHERE ST_Contains(boundary,p);
'@ -f $municipality) | ConvertFrom-Json
    Assert ($points.Count -eq 4) 'Los puntos de prueba deben estar dentro de Xalapa.'
    $point = $points[0]
    $locationBody = @{ latitude=$point.latitude; longitude=$point.longitude }
    $territory = Invoke-RestMethod "$api/locations/validate" -Method Post -ContentType 'application/json' -Body ($locationBody | ConvertTo-Json -Compress)
    Assert ($territory.valid -and $territory.municipality.id -eq $municipality -and
        $territory.municipality.municipalityCode -eq '30087') 'El punto de prueba no cumple el contrato territorial.'

    docker compose run -d --rm --no-deps --name $worker -e "RabbitMq__IncidentExchange=$exchange" -e "RabbitMq__GeospatialQueue=$queue" geospatial-service | Out-Null
    Assert ($LASTEXITCODE -eq 0) 'No inicio el consumidor aislado.'
    $workerStarted = $true
    Wait-For 'RabbitMQ no registro el consumidor de prueba.' { $null -ne (Connection $queue) }
    $null = Broker Get "queues/%2F/$queue"
    $events = @(for ($i=0; $i -lt $ids.Count; $i++) {
        @{ eventId=[Guid]::NewGuid(); occurredAt=$time.ToString('O'); incidentId=$ids[$i]; municipalityId=$municipality
            categoryCode=$category; latitude=$points[$i].latitude; longitude=$points[$i].longitude }
    })
    foreach ($event in $events) { Publish 'incident.created.v1' $event }
    Publish 'incident.created.v1' $events[0]
    Wait-For 'PostGIS no recibio las cuatro proyecciones iniciales.' {
        (Db "SELECT count(*) FROM geo_incidents WHERE `"IncidentId`" IN ($sqlIds) AND `"Status`" = 'Pending';") -eq '4'
    }
    $filter = "municipalityId=$municipality&categoryCode=$category"
    $lat = $point.latitude.ToString($culture)
    $lon = $point.longitude.ToString($culture)
    $near = "incidents/nearby?latitude=$lat&longitude=$lon&radiusMeters=50&$filter"
    Assert ((Public-Json $near).items.Count -eq 4 -and (Public-Json "clusters?$filter").metrics.incidentCount -eq 0 -and
        (Public-Json "hotspots?$filter").metrics.incidentCount -eq 0) 'La consulta de mapa no publicó solo los Pending validados.'
    $lookup = @{ latitude=$point.latitude; longitude=$point.longitude; municipalityId=$municipality
        categoryCode=$category; referenceTime=[DateTimeOffset]::UtcNow.ToString('O'); limit=10 }
    $internal = 'http://geospatial-service:8080/internal/duplicates/candidates'
    $null = Internal-Request $internal $lookup '' 401
    $null = Internal-Request $internal $lookup ('f' * 64) 401
    $null = Internal-Request 'http://api-gateway:8080/api/geo/internal/duplicates/candidates' $lookup $secret 404
    $candidates = (Internal-Request $internal $lookup $secret 200).candidates
    Assert ($candidates.Count -eq 4 -and @($candidates | Where-Object { $_.status -ne 'Pending' -or $_.incidentId -notin $ids }).Count -eq 0 -and
        !(Compare-Object @('incidentId','distanceMeters','categoryCode','status','score','confidence','reasons') $candidates[0].PSObject.Properties.Name)) 'Respuesta privada de duplicados incorrecta.'

    foreach ($id in $ids) {
        Publish 'incident.status-changed.v1' @{ eventId=[Guid]::NewGuid(); occurredAt=$time.AddSeconds(15).ToString('O')
            incidentId=$id; municipalityId=$municipality; previousStatus='Pending'; newStatus='Assigned' }
    }
    Wait-For 'Los cambios a Assigned no llegaron al mapa.' { (Public-Json $near).items.Count -eq 4 }
    $prox = GeoJson "$near&format=geojson"
    $center = $prox.features[0].geometry.coordinates
    Assert ($prox.type -eq 'FeatureCollection' -and $prox.features.Count -eq 4 -and $prox.features[0].geometry.type -eq 'Point' -and
        [Math]::Abs($center[0]-$point.longitude) -lt 0.000001 -and [Math]::Abs($center[1]-$point.latitude) -lt 0.000001) 'Contrato de puntos GeoJSON incorrecto.'
    $south = ($point.latitude - 0.002).ToString($culture)
    $north = ($point.latitude + 0.002).ToString($culture)
    $west = ($point.longitude - 0.002).ToString($culture)
    $east = ($point.longitude + 0.002).ToString($culture)
    $bounds = "incidents/in-bounds?south=$south&north=$north&west=$west&east=$east&$filter"
    $features = GeoJson "$bounds&limit=2&format=geojson"
    Assert ($features.features.Count -eq 2 -and $features.nextCursor -and
        (Public-Json "$bounds&limit=2&after=$($features.nextCursor)").items.Count -eq 2) 'La paginacion GeoJSON por area no coincide.'
    $clusters = GeoJson "clusters?${filter}&format=geojson"
    $hotspots = GeoJson "hotspots?${filter}&format=geojson"
    Assert ($clusters.features[0].geometry.type -eq 'Polygon' -and $clusters.parameters.projectedSrid -eq 32614 -and
        $clusters.metrics.clusteredIncidentCount -eq 4 -and $hotspots.metrics.hotspotCount -eq 1 -and
        $hotspots.features[0].geometry.type -eq 'Polygon' -and $hotspots.features[0].properties.level -eq 'low') 'DBSCAN o hotspot no reflejo los cuatro eventos.'

    $closed = @{ eventId=[Guid]::NewGuid(); occurredAt=$time.AddSeconds(30).ToString('O'); incidentId=$ids[0]; municipalityId=$municipality }
    Publish 'incident.resolved.v1' $closed
    Publish 'incident.resolved.v1' $closed
    Wait-For 'El incidente resuelto no desaparecio de la consulta del mapa.' {
        (Public-Json $near).items.Count -eq 3
    }
    Assert ((Public-Json "$near&status=Resolved").items.Count -eq 0 -and
        (Internal-Request $internal $lookup $secret 200).candidates.Count -eq 3 -and
        (Public-Json "clusters?${filter}&status=Assigned").metrics.clusteredIncidentCount -eq 3 -and
        (Public-Json "hotspots?${filter}&status=Assigned").metrics.hotspotCount -eq 0 -and
        (Db "SELECT count(*) FROM geo_incident_inbox WHERE `"IncidentId`" IN ($sqlIds);") -eq '9') 'No se aplico la visibilidad del estado o la idempotencia.'

    $old = Connection 'urbango.geospatial.incidents.v1'
    Assert ($old) 'Falta el consumidor habitual de Geospatial.'
    docker compose restart geospatial-service | Out-Null
    Assert ($LASTEXITCODE -eq 0) 'Fallo el reinicio de Geospatial.'
    Wait-For 'Geospatial no recupero PostgreSQL y RabbitMQ tras su reinicio.' {
        $current = Connection 'urbango.geospatial.incidents.v1'
        if (!$current -or $current.name -eq $old.name) { return $false }
        try { (Public-Json 'ready').status -eq 'ready' } catch { $false }
    }
    Assert ((Public-Json $near).items.Count -eq 3 -and (Public-Json "hotspots?$filter").metrics.hotspotCount -eq 1) 'El reinicio perdio la proyeccion.'
    $logs = docker compose logs --since $since geospatial-service api-gateway | Out-String
    Assert (!$logs.Contains($secret)) 'La credencial interna aparecio en los logs.'
    Write-Host 'OK: broker, PostGIS, visibilidad, GeoJSON, duplicados, DBSCAN, hotspot y reinicio por Compose.'
}
finally {
    try {
        if ($workerStarted) {
            docker stop $worker | Out-Null
            Assert ($LASTEXITCODE -eq 0) 'No se pudo detener el consumidor aislado.'
            try {
                foreach ($path in @("queues/%2F/$queue", "queues/%2F/$queue.dead", "exchanges/%2F/$exchange")) {
                    try { $null = Broker Delete $path }
                    catch { if (!$_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 404) { throw } }
                }
            }
            finally {
                $null = Db "BEGIN; DELETE FROM geo_incident_inbox WHERE `"IncidentId`" IN ($sqlIds); DELETE FROM geo_incidents WHERE `"IncidentId`" IN ($sqlIds); COMMIT;"
                $remaining = Db ("SELECT (SELECT count(*) FROM geo_incident_inbox WHERE `"IncidentId`" IN ($sqlIds)) " +
                    "+ (SELECT count(*) FROM geo_incidents WHERE `"IncidentId`" IN ($sqlIds));")
                Assert ($remaining -eq '0') 'Quedaron filas temporales.'
                Assert ((Db $municipalFingerprint) -eq $fingerprint) 'Se modificaron los municipios durante la prueba.'
            }
        }
    }
    finally { Pop-Location }
}
