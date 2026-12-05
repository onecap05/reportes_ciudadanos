$ErrorActionPreference = 'Stop'
$base = 'http://localhost:8080/api'
function Assert([bool]$ok, [string]$label) {
    if (-not $ok) { throw "FAIL: $label" }
    Write-Host "OK $label"
}
function Expect-Status([string]$url, [int]$expected, [hashtable]$headers = @{}) {
    $status = 0
    try { $response = Invoke-WebRequest -UseBasicParsing -Uri $url -Headers $headers; $status = [int]$response.StatusCode }
    catch { if ($null -eq $_.Exception.Response) { throw }; $status = [int]$_.Exception.Response.StatusCode }
    Assert ($status -eq $expected) "$expected $url (actual: $status)"
}
$credential = Get-Credential -Message 'Cuenta verificada con rol municipal'
if ($null -eq $credential) { throw 'Prueba cancelada.' }
$grant = Invoke-RestMethod "$base/identity/login" -Method Post -ContentType 'application/json' -Body (@{email=$credential.UserName;password=$credential.GetNetworkCredential().Password}|ConvertTo-Json)
$headers = @{Authorization="Bearer $($grant.accessToken)"}
$profile = Invoke-RestMethod "$base/identity/me" -Headers $headers
$roles = @($profile.municipalRoles | Where-Object {$_.role -eq 'municipal'})
Assert ($roles.Count -gt 0) 'Cuenta con permisos municipales'
$municipality = $roles[0].municipalityId
$url = "$base/community/municipalities/$municipality/metrics"
Expect-Status $url 401
Expect-Status "$base/community/municipalities/$([guid]::NewGuid())/metrics" 403 $headers
Expect-Status "${url}?days=0" 400 $headers
Expect-Status "${url}?days=91" 400 $headers
foreach ($days in @(1,7,30,90)) {
    $m = Invoke-RestMethod "${url}?days=$days" -Headers $headers
    Assert ($m.municipalityId -eq $municipality) 'Municipio correcto'
    Assert (@($m.daily).Count -eq $days) "Serie de $days dias"
    $sum = ($m.daily | Measure-Object -Property confirmations -Sum).Sum
    Assert ([long]$sum -eq [long]$m.confirmations) 'Total coincide con serie diaria'
    Assert ($m.participants -ge 0 -and $m.participants -le $m.confirmations) 'Participantes distintos validos'
    Assert ($m.openIncidents -ge 0 -and $m.closedIncidents -ge 0) 'Estados no negativos'
    for ($i=1;$i -lt $m.daily.Count;$i++) {
        Assert (([datetime]$m.daily[$i].date - [datetime]$m.daily[$i-1].date).Days -eq 1) 'Fechas consecutivas'
    }
}
$default = Invoke-RestMethod $url -Headers $headers
Assert (@($default.daily).Count -eq 30) 'Periodo por defecto'
$default | ConvertTo-Json -Depth 5
Remove-Variable credential,grant,headers
Write-Host 'Pruebas de metricas completadas. No se modificaron incidentes ni votos.'
