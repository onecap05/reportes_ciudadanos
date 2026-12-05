# Integration test for local development only. Creates a labelled report through Incident API.
param([switch]$TestStatus, [switch]$KeepUnread, [guid]$ExistingIncidentId = [guid]::Empty)
if ($TestStatus -and $KeepUnread) { throw 'Usa solo uno de los modos TestStatus o KeepUnread.' }
if ($TestStatus -and $ExistingIncidentId -ne [guid]::Empty) { throw 'TestStatus requiere un reporte nuevo de prueba.' }
$ErrorActionPreference = 'Stop'
$base = 'http://localhost:8080/api'
function Assert-True($value,[string]$message) { if (-not $value) { throw "FAIL: $message" }; Write-Host "OK $message" }
function Call-Api([string]$path,[string]$method='GET',$data=$null,$headers=@{}) {
    $request = @{ Uri="$base$path"; Method=$method; Headers=$headers; TimeoutSec=20 }
    if ($null -ne $data) { $request.ContentType='application/json'; $request.Body=($data | ConvertTo-Json -Depth 8 -Compress) }
    Invoke-RestMethod @request
}
function Login([string]$label) {
    $cred = Get-Credential -Message "$label (correo electronico y password)"
    if ($null -eq $cred) { throw 'Autenticacion cancelada.' }
    $grant = Call-Api '/identity/login' 'POST' @{email=$cred.UserName;password=$cred.GetNetworkCredential().Password}
    return @{Authorization="Bearer $($grant.accessToken)"}
}
function Expect-Status([string]$path,[int]$expected,$headers=@{}) {
    $actual=200
    try { Call-Api $path 'GET' $null $headers | Out-Null }
    catch { if ($null -eq $_.Exception.Response) { throw }; $actual=[int]$_.Exception.Response.StatusCode }
    Assert-True ($actual -eq $expected) "$expected $path (actual $actual)"
}
# Windows PowerShell 5.1 can emit a JSON array as a single pipeline object.
# Iterate the returned collection explicitly before filtering or counting.
function Read-Notices([string]$path,$headers) {
    $response = Call-Api $path 'GET' $null $headers
    foreach ($item in $response) {
        if ($null -ne $item) { Write-Output $item }
    }
}
function Find-Notice($headers,[string]$incident,[string]$municipality,[string]$kind) {
    for ($i=0; $i -lt 30; $i++) {
        $notices=@(Read-Notices "/notifications/inbox?municipalityId=$municipality&limit=100" $headers)
        $match=@($notices | Where-Object { $_.incidentId -eq $incident -and $_.kind -eq $kind })
        if ($match.Count -gt 0) { Assert-True ($match.Count -eq 1) "Un aviso $kind"; return $match[0] }
        Start-Sleep -Seconds 2
    }
    throw "No se recibio $kind. Consulta logs de incident-service y notification-service; no repitas el registro sin revisar."
}
foreach ($service in @('identity','notifications','incidents','geo')) { Call-Api "/$service/health" | Out-Null }
$author=Login 'Cuenta ciudadana autora del reporte'
$other=Login 'Otra cuenta verificada para comprobar privacidad'
$a=Call-Api '/identity/me' 'GET' $null $author
$b=Call-Api '/identity/me' 'GET' $null $other
Assert-True ($a.id -ne $b.id) 'Cuentas distintas'
$fixture='backend/services/geospatial-service/tests/Location-Fixtures.sql'
$raw=Get-Content -Raw $fixture | docker compose exec -T postgres sh -c 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d geospatial_db'
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron obtener las coordenadas de prueba.' }
$points=($raw -join "`n") | ConvertFrom-Json
$point=$points.'30087'
if (-not $point.id -or -not $point.body) { throw 'Importa primero los municipios reales en Geospatial.' }
$m=[string]$point.id; $coords=$point.body | ConvertFrom-Json
$admin=$null
if ($TestStatus) {
    $admin=Login 'Administrador municipal de Xalapa'
    $profile=Call-Api '/identity/me' 'GET' $null $admin
    Assert-True (@($profile.municipalRoles | Where-Object { $_.role -eq 'municipal' -and $_.municipalityId -eq $m }).Count -gt 0) 'Administrador autorizado para Xalapa real'
}
if ($ExistingIncidentId -ne [guid]::Empty) {
    $i=$ExistingIncidentId.ToString('D')
    Write-Host "Reutilizando incidente de prueba: $i. No se creara otro reporte."
} else {
    if ((Read-Host 'Se creara un reporte DE PRUEBA en Xalapa local. Escribe SI para continuar') -ne 'SI') { throw 'Prueba cancelada.' }
    $title='PRUEBA NOTIFICACIONES '+[guid]::NewGuid().ToString('N').Substring(0,8)
    $report=Call-Api '/incidents/reports' 'POST' @{title=$title;description='Reporte local de prueba de notificaciones. No requiere atencion real.';categoryCode='pothole';latitude=[double]$coords.latitude;longitude=[double]$coords.longitude} $author
    $i=[string]$report.incidentId
    Assert-True ($i -and $report.municipalityId -eq $m) 'Reporte real creado en Xalapa'
    Write-Host "Incidente de prueba: $i; folio: $($report.folio)"
}
$notice=Find-Notice $author $i $m 'incident-created'
$noticeId = [guid]::Empty
Assert-True ([guid]::TryParse([string]$notice.id, [ref]$noticeId) -and $noticeId -ne [guid]::Empty) 'Identificador unico del aviso'
$id=$noticeId.ToString('D')
Expect-Status "/notifications/inbox/$id" 401
Expect-Status "/notifications/inbox/$id" 404 $other
$detail=Call-Api "/notifications/inbox/$id" 'GET' $null $author
Assert-True ($detail.incidentId -eq $i -and $detail.municipalityId -eq $m -and $null -eq $detail.readAt) 'Detalle correcto y sin leer'
$foreign=[guid]::NewGuid().ToString()
$filtered=@(Read-Notices "/notifications/inbox?municipalityId=$m&limit=1" $author)
Assert-True ($filtered.Count -eq 1 -and $filtered[0].municipalityId -eq $m) 'Filtro municipal antes de paginar'
$empty=@(Read-Notices "/notifications/inbox?municipalityId=$foreign" $author)
Assert-True ($empty.Count -eq 0) 'Sin avisos en municipio inexistente'
Expect-Status '/notifications/inbox?municipalityId=00000000-0000-0000-0000-000000000000' 400 $author
if ($KeepUnread) {
    $pending=@(Read-Notices "/notifications/inbox?municipalityId=$m&unreadOnly=true&limit=100" $author | Where-Object { $_.id -eq $id })
    Assert-True ($pending.Count -eq 1) 'Aviso disponible en Sin leer'
    Write-Host 'Aviso sin leer conservado para la prueba visual. Entra con la cuenta autora.'
    Write-Host 'Reporte local de prueba conservado; no requiere atencion real.'
    return
}
Call-Api "/notifications/inbox/$id/read" 'PUT' $null $author | Out-Null
$read=Call-Api "/notifications/inbox/$id" 'GET' $null $author
Assert-True ($null -ne $read.readAt) 'Marcado como leido persistido'
$unread=@(Read-Notices "/notifications/inbox?municipalityId=$m&unreadOnly=true&limit=100" $author | Where-Object { $_.id -eq $id })
Assert-True ($unread.Count -eq 0) 'El aviso ya no aparece en Sin leer'
if ($TestStatus) {
    $preferences=Call-Api '/notifications/preferences' 'GET' $null $author
    try {
        Call-Api '/notifications/preferences' 'PUT' @{statusUpdates=$true} $author | Out-Null
        $route="/incidents/municipalities/$m/incidents/$i"
        $current=Call-Api $route 'GET' $null $admin
        $review=Call-Api "$route/status" 'POST' @{status='InReview';revision=$current.revision;observation='Prueba local de notificaciones'} $admin
        $statusNotice=Find-Notice $author $i $m 'status-changed'
        Expect-Status "/notifications/inbox/$($statusNotice.id)" 404 $other
        Call-Api "$route/status" 'POST' @{status='Cancelled';revision=$review.revision;observation='Cierre de reporte de prueba local'} $admin | Out-Null
        Write-Host 'Reporte de prueba cancelado.'
    } finally { Call-Api '/notifications/preferences' 'PUT' @{statusUpdates=[bool]$preferences.statusUpdates} $author | Out-Null }
} else { Write-Host 'Reporte de prueba conservado; cancelalo desde el flujo municipal cuando este disponible.' }
Write-Host 'Pruebas principales terminadas. Revisa la bandeja con la cuenta autora.'
