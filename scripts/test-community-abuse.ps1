# Solo entorno local de desarrollo. Crea y cierra un incidente ficticio.
$ErrorActionPreference = 'Stop'
$base = 'http://localhost:8080/api'
$municipality = '11111111-1111-4111-8111-111111111111'
function Login([string]$message) {
    $credential = Get-Credential -Message $message
    if ($null -eq $credential) { throw 'Prueba cancelada.' }
    $grant = Invoke-RestMethod "$base/identity/login" -Method Post -ContentType 'application/json' -Body (@{email=$credential.UserName;password=$credential.GetNetworkCredential().Password}|ConvertTo-Json)
    return @{Authorization="Bearer $($grant.accessToken)"}
}
function Assert([bool]$condition,[string]$label) { if (-not $condition) { throw "FALLO: $label" }; Write-Host "OK $label" }
function Expect([int]$expected,[scriptblock]$action,[string]$label) {
    try { & $action | Out-Null; $actual = 200 } catch { if ($null -eq $_.Exception.Response) { throw }; $actual = [int]$_.Exception.Response.StatusCode }
    Assert ($actual -eq $expected) "$label ($actual esperado $expected)"
}
$admin = Login 'Administrador del municipio ficticio (usuario2@urbango.test)'
$voter = Login 'Ciudadano de prueba sin rol municipal (prueba@urbango.test)'
$a = Invoke-RestMethod "$base/identity/me" -Headers $admin
$v = Invoke-RestMethod "$base/identity/me" -Headers $voter
Assert ($a.id -ne $v.id) 'Dos cuentas distintas'
Assert (@($a.municipalRoles | Where-Object {$_.role -eq 'municipal' -and $_.municipalityId -eq $municipality}).Count -gt 0) 'Administrador de municipio ficticio'
Assert (@($v.municipalRoles | Where-Object {$_.role -eq 'municipal' -and $_.municipalityId -eq $municipality}).Count -eq 0) 'Ciudadano sin permiso municipal'
$url = "$base/community/municipalities/$municipality/alerts"
Expect 401 {Invoke-RestMethod $url} 'Sin sesion'
Expect 403 {Invoke-RestMethod $url -Headers $voter} 'Ciudadano no autorizado'
Expect 403 {Invoke-RestMethod "$base/community/municipalities/$([guid]::NewGuid())/alerts" -Headers $admin} 'Otro municipio'
Expect 400 {Invoke-RestMethod "${url}?days=0" -Headers $admin} 'Periodo inferior invalido'
Expect 400 {Invoke-RestMethod "${url}?days=31" -Headers $admin} 'Periodo superior invalido'
$ru = (docker compose exec -T rabbitmq printenv RABBITMQ_DEFAULT_USER).Trim()
$rp = (docker compose exec -T rabbitmq printenv RABBITMQ_DEFAULT_PASS).Trim()
$rh = @{Authorization=('Basic '+[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("${ru}:$rp")))}
Remove-Variable rp
$incident = [guid]::NewGuid().ToString()
function Publish([int]$revision,[bool]$open) {
    $eventId = [guid]::NewGuid().ToString()
    $payload = @{eventId=$eventId;occurredAt=[DateTimeOffset]::UtcNow.ToString('o');incidentId=$incident;municipalityId=$municipality;revision=$revision;isOpenForConfirmation=$open;authorIds=@($a.id)} | ConvertTo-Json -Compress
    $message = @{properties=@{delivery_mode=2;content_type='application/json';message_id=$eventId};routing_key='urbango.community.incident-snapshots.v1';payload=$payload;payload_encoding='string'} | ConvertTo-Json -Depth 6
    $r=Invoke-RestMethod 'http://localhost:15672/api/exchanges/%2F/amq.default/publish' -Method Post -Headers $rh -ContentType 'application/json' -Body $message
    if (-not $r.routed) { throw 'Cola no disponible.' }
}
$summaryUrl = "$base/community/incidents/$incident/summary"
$voteUrl = "$base/community/incidents/$incident/confirmations"
function WaitSummary([bool]$open) {
    for($i=0;$i -lt 30;$i++) {
        try { $s=Invoke-RestMethod $summaryUrl -Headers $admin; if($s.isOpen -eq $open) { return $s } }
        catch { if($null -eq $_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 404) { throw } }
        Start-Sleep -Seconds 1
    }
    throw 'No se recibio snapshot.'
}
try {
    Publish 1 $true
    $null=WaitSummary $true
    # Start at a fresh minute; do not use the two test accounts in parallel during this test.
    Write-Host 'Alineando la prueba a un minuto nuevo para verificar el limite fijo.'
    Start-Sleep -Seconds (62-[DateTime]::UtcNow.Second)
    $minute=[DateTime]::UtcNow.ToString('yyyy-MM-dd HH:mm')
    Expect 200 {Invoke-RestMethod $voteUrl -Method Post -Headers $voter} 'Voto valido'
    1..3 | ForEach-Object { Expect 403 {Invoke-RestMethod $voteUrl -Method Post -Headers $admin} 'Voto propio rechazado' }
    1..19 | ForEach-Object { Expect 409 {Invoke-RestMethod $voteUrl -Method Post -Headers $voter} 'Voto duplicado rechazado' }
    Expect 429 {Invoke-RestMethod $voteUrl -Method Post -Headers $voter} 'Limite por cuenta'
    Assert ([DateTime]::UtcNow.ToString('yyyy-MM-dd HH:mm') -eq $minute) 'Prueba dentro del mismo minuto'
    Expect 403 {Invoke-RestMethod $voteUrl -Method Post -Headers $admin} 'La cuota de otra cuenta no se consume'
    $s=Invoke-RestMethod $summaryUrl -Headers $voter
    Assert ($s.confirmations -eq 1 -and $s.priority -eq 'low' -and $s.revision -eq 1) 'Los rechazos no aumentan votos ni prioridad'
    $alerts=Invoke-RestMethod "${url}?days=1" -Headers $admin
    $items=@($alerts.items | Where-Object {$_.incidentId -eq $incident})
    Assert (@($items | Where-Object {$_.reason -eq 'duplicate' -and $_.attempts -ge 3}).Count -gt 0) 'Alerta de duplicados'
    Assert (@($items | Where-Object {$_.reason -eq 'own' -and $_.attempts -ge 3}).Count -gt 0) 'Alerta de voto propio'
    Assert (@($items | Where-Object {$_.reason -eq 'limit' -and $_.attempts -ge 1}).Count -gt 0) 'Alerta de limite'
    Assert (@($items | Where-Object {$_.PSObject.Properties.Name -contains 'userId'}).Count -eq 0) 'Sin identidad de votantes en respuesta'
    Write-Host 'Pruebas principales de abuso correctas. Revisa el dashboard municipal.'
} finally {
    Publish 2 $false
    $null=WaitSummary $false
    Write-Host "Incidente ficticio cerrado: $incident (se conserva para pruebas visuales)."
}
