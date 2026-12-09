#Requires -Version 5.1
param([switch] $Browser)
$ErrorActionPreference='Stop'
$OutputEncoding=[Text.UTF8Encoding]::new($false)
$repo=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repo
$id=[guid]::NewGuid().ToString('N').Substring(0,10)
$pg="urbango-admin-pg-$id"; $rabbit="urbango-admin-rabbit-$id"; $mail="urbango-admin-mail-$id"
$work=(New-Item -ItemType Directory -Force -Path "secrets/administration-test-$id").FullName
$containers=@()
$processes=[Collections.Generic.List[Diagnostics.Process]]::new()

function Assert-Native([string]$operation) {
    if ($LASTEXITCODE -ne 0) { throw "Falló $operation." }
}
function Port([string]$container,[int]$port) { [int](docker port $container "$port/tcp").Split(':')[-1] }
function FreePort {
    $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
    $listener.Start()
    try { $listener.LocalEndpoint.Port } finally { $listener.Stop() }
}
function Sql([string]$database,[string]$sql) {
    $sql | docker exec -i $pg psql -X -qAt -v ON_ERROR_STOP=1 -U postgres -d $database -f -
    Assert-Native "PostgreSQL aislado ($database)"
}
function RunService([string]$path,[string]$name,[int]$port,[string]$database) {
    $env:ASPNETCORE_URLS="http://127.0.0.1:$port"
    $env:ConnectionStrings__Default="$connection;Database=$database"
    $artifact=Join-Path $repo "$path/bin/Release/net10.0/$name.dll"
    $processes.Add((Start-Process dotnet -ArgumentList ('"' + $artifact + '"') -WorkingDirectory (Split-Path -Parent $artifact) -RedirectStandardOutput (Join-Path $work "$name.log") -RedirectStandardError (Join-Path $work "$name.error.log") -PassThru -WindowStyle Hidden))
}
function WaitHealth([int]$port) {
    for($attempt=0;$attempt -lt 35;$attempt++){
        try { if ((Invoke-RestMethod "http://127.0.0.1:$port/health" -TimeoutSec 2).status -eq 'ok'){return} } catch {}
        Start-Sleep -Milliseconds 500
    }
    throw "El servicio aislado en $port no inició. Revisa sus logs locales en $work."
}
function NewKey {
    $bytes=[byte[]]::new(32)
    $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes); [Convert]::ToBase64String($bytes) } finally { $rng.Dispose() }
}

try {
    dotnet build backend/UrbanGo.slnx -c Release -v quiet
    Assert-Native 'compilación Release'
    docker run --rm -d --name $pg --tmpfs /var/lib/postgresql/data -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1::5432 postgis/postgis:17-3.7 | Out-Null
    Assert-Native 'inicio de PostgreSQL aislado'; $containers += $pg
    $env:RABBITMQ_DEFAULT_USER='administration_test'
    $env:RABBITMQ_DEFAULT_PASS=[guid]::NewGuid().ToString('N')
    docker run --rm -d --name $rabbit --tmpfs /var/lib/rabbitmq -e RABBITMQ_DEFAULT_USER -e RABBITMQ_DEFAULT_PASS -p 127.0.0.1:5672:5672 rabbitmq:4.2-management | Out-Null
    Assert-Native 'inicio de RabbitMQ aislado'; $containers += $rabbit
    docker run --rm -d --name $mail -p 127.0.0.1::1025 -p 127.0.0.1::8025 axllent/mailpit:latest | Out-Null
    Assert-Native 'inicio de Mailpit aislado'; $containers += $mail
    for($attempt=0;$attempt -lt 30;$attempt++){
        docker exec $pg pg_isready -h localhost -U postgres -q
        if($LASTEXITCODE -eq 0){break}
        Start-Sleep -Seconds 1
    }
    $connection="Host=127.0.0.1;Port=$(Port $pg 5432);Username=postgres"
    $env:ASPNETCORE_ENVIRONMENT='Development'
    $env:Jwt__SigningKey=NewKey
    $env:MailProtection__Key=NewKey
    $env:Geospatial__InternalToken=[guid]::NewGuid().ToString('N')
    $env:RabbitMq__Host='127.0.0.1'
    $env:RabbitMq__Username=$env:RABBITMQ_DEFAULT_USER
    $env:RabbitMq__Password=$env:RABBITMQ_DEFAULT_PASS
    $env:Smtp__Host='127.0.0.1'
    $env:Smtp__Port=Port $mail 1025
    $env:Smtp__EnableTls='false'
    foreach($db in @('identity_db','geospatial_db','notification_db','incident_db')) { Sql postgres "CREATE DATABASE $db;" }
    $identity='backend/services/identity-service/src/UrbanGo.Identity.Api'
    $geo='backend/services/geospatial-service/src/UrbanGo.Geospatial.Api'
    $env:ConnectionStrings__Default="$connection;Database=identity_db"
    dotnet ef database update --configuration Release --no-build --project backend/services/identity-service/src/UrbanGo.Identity.Infrastructure --startup-project $identity | Out-Null
    Assert-Native 'migraciones aisladas de Identity'
    $env:ConnectionStrings__Default="$connection;Database=geospatial_db"
    dotnet "$geo/bin/Release/net10.0/UrbanGo.Geospatial.Api.dll" migrate | Out-Null
    Assert-Native 'migraciones aisladas de Geospatial'
    $incident='backend/services/incident-service/src/UrbanGo.Incident.Api'
    $env:ConnectionStrings__Default="$connection;Database=incident_db"
    dotnet "$incident/bin/Release/net10.0/UrbanGo.Incident.Api.dll" migrate | Out-Null
    Assert-Native 'migraciones aisladas de Incident'
    Sql notification_db (Get-Content -Raw 'backend/services/notification-service/database/001-notifications.sql')
    foreach($municipality in @('758e8050-dd8a-4d87-b831-8a690b2cbe8c','7ae8b850-8739-430e-b72e-622007b66c8b')){
        $feature=(curl.exe -fsS "http://localhost:8080/api/geo/municipalities/$municipality/boundary" | Out-String) | ConvertFrom-Json
        Assert-Native 'lectura del límite oficial'
        $properties=$feature.properties
        if($properties.stateCode -ne '30' -or $properties.municipalityCode -notin @('087','038') -or $properties.name -notin @('Xalapa','Coatepec')){
            throw 'El catálogo local devolvió otro municipio.'
        }
        $shape=$feature.geometry | ConvertTo-Json -Compress -Depth 40
        Sql geospatial_db @"
INSERT INTO municipalities ("Id","Name","StateCode","MunicipalityCode","Boundary","IsActive","CreatedAt")
VALUES ('$municipality','$($properties.name)','30','$($properties.municipalityCode)',ST_SetSRID(ST_GeomFromGeoJSON('$shape'),4326),true,now());
"@
    }
    $identityPort=FreePort; $geoPort=FreePort; $mailServicePort=FreePort; $gatewayPort=FreePort; $incidentPort=FreePort
    $env:Identity__BaseUrl="http://127.0.0.1:$identityPort"
    $env:Geospatial__BaseUrl="http://127.0.0.1:$geoPort"
    $env:Notification__BaseUrl="http://127.0.0.1:$mailServicePort"
    [Environment]::SetEnvironmentVariable('ReverseProxy__Clusters__identity-cluster__Destinations__primary__Address', $env:Identity__BaseUrl + '/')
    [Environment]::SetEnvironmentVariable('ReverseProxy__Clusters__geo-cluster__Destinations__primary__Address', $env:Geospatial__BaseUrl + '/')
    [Environment]::SetEnvironmentVariable('ReverseProxy__Clusters__notifications-cluster__Destinations__primary__Address', $env:Notification__BaseUrl + '/')
    [Environment]::SetEnvironmentVariable('ReverseProxy__Clusters__incidents-cluster__Destinations__primary__Address', "http://127.0.0.1:$incidentPort/")
    RunService $identity UrbanGo.Identity.Api $identityPort identity_db
    RunService $geo UrbanGo.Geospatial.Api $geoPort geospatial_db
    RunService 'backend/services/notification-service/src/UrbanGo.Notification.Api' UrbanGo.Notification.Api $mailServicePort notification_db
    RunService $incident UrbanGo.Incident.Api $incidentPort incident_db
    RunService 'backend/gateway/UrbanGo.ApiGateway' UrbanGo.ApiGateway $gatewayPort identity_db
    foreach($port in @($identityPort,$geoPort,$mailServicePort,$gatewayPort,$incidentPort)){ WaitHealth $port }
    $env:ADMIN_TEST_GATEWAY="http://127.0.0.1:$gatewayPort"
    $env:ADMIN_TEST_MAIL="http://127.0.0.1:$(Port $mail 8025)"
    $env:ADMIN_TEST_POSTGRES=$pg
    $env:ADMIN_TEST_MAIL_CONTAINER=$mail
    $env:ADMIN_TEST_ARTIFACTS=$work
    if($Browser){ node scripts/test-system-administration.mjs --browser } else { node scripts/test-system-administration.mjs }
    Assert-Native 'escenarios de administración'
} finally {
    foreach($process in $processes){ if(-not $process.HasExited){ Stop-Process -Id $process.Id } }
    foreach($container in $containers){ docker stop $container | Out-Null }
}
