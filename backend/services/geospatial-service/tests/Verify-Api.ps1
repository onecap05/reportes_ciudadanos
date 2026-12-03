param([string] $BaseUrl = 'http://localhost:8080/api/geo')
$ErrorActionPreference = 'Stop'
$BaseUrl = $BaseUrl.TrimEnd('/')

function Assert-GeoCondition($Condition, [string] $Message) {
    if (!$Condition) { throw $Message }
}

function Assert-GeoStatus([string] $Route, [int] $Expected, [string] $Method = 'Get') {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl$Route" -Method $Method -TimeoutSec 15
        $actual = [int]$response.StatusCode
    } catch {
        if (!$_.Exception.Response) { throw }
        $actual = [int]$_.Exception.Response.StatusCode
    }
    Assert-GeoCondition ($actual -eq $Expected) "$Method $Route devolvió $actual, se esperaba $Expected."
}

$live = Invoke-RestMethod -Uri "$BaseUrl/health" -TimeoutSec 15
$ready = Invoke-RestMethod -Uri "$BaseUrl/ready" -TimeoutSec 15
Assert-GeoCondition ($live.service -eq 'geospatial-service' -and $live.status -eq 'ok') 'Liveness incorrecto.'
Assert-GeoCondition ($ready.status -eq 'ready') 'Readiness incorrecto.'

$all = Invoke-RestMethod -Uri "$BaseUrl/municipalities?includeInactive=true" -TimeoutSec 15
$active = Invoke-RestMethod -Uri "$BaseUrl/municipalities" -TimeoutSec 15
Assert-GeoCondition (@($active | Where-Object { ! $_.isActive }).Count -eq 0) 'El listado público incluye municipios inactivos.'
Assert-GeoCondition (@($active).Count -eq @($all | Where-Object { $_.isActive }).Count) 'El filtro público de actividad es inconsistente.'
Assert-GeoCondition (@($all | Where-Object { $_.PSObject.Properties['boundary'] -or $_.PSObject.Properties['geometry'] }).Count -eq 0) 'El listado incluye geometría.'

$expected = [ordered]@{ '038' = 'Coatepec'; '087' = 'Xalapa' }
foreach ($code in $expected.Keys) {
    $rows = @($all | Where-Object { $_.stateCode -eq '30' -and $_.municipalityCode -eq $code })
    Assert-GeoCondition ($rows.Count -eq 1) "La clave 30$code debe aparecer una vez."
    $row = $rows[0]
    Assert-GeoCondition ($row.name -eq $expected[$code] -and $row.id) "Municipio 30$code inesperado."
    $detail = Invoke-RestMethod -Uri "$BaseUrl/municipalities/$($row.id)" -TimeoutSec 15
    Assert-GeoCondition ($detail.id -eq $row.id -and $detail.createdAt -and $detail.isActive -eq $row.isActive) 'Detalle inválido.'
    Assert-GeoCondition (!$detail.PSObject.Properties['geometry'] -and !$detail.PSObject.Properties['boundary']) 'El detalle incluye geometría.'

    $response = Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/municipalities/$($row.id)/boundary" -TimeoutSec 15
    $content = if ($response.Content -is [byte[]]) {
        [Text.Encoding]::UTF8.GetString($response.Content)
    } else {
        $response.Content
    }
    $feature = $content | ConvertFrom-Json
    Assert-GeoCondition ($response.Headers['Content-Type'] -match '^application/geo\+json') 'Content-Type incorrecto.'
    Assert-GeoCondition ($feature.type -eq 'Feature' -and $feature.id -eq $row.id -and
        $feature.geometry.type -eq 'MultiPolygon' -and $feature.geometry.coordinates.Count -gt 0 -and
        $feature.properties.municipalityCode -eq $code -and !$feature.PSObject.Properties['crs']) 'Feature inválido.'
    foreach ($polygon in $feature.geometry.coordinates) {
        foreach ($ring in $polygon) {
            $first = $ring[0]
            $last = $ring[-1]
            Assert-GeoCondition ($ring.Count -ge 4 -and $first.Count -eq 2 -and
                $first[0] -eq $last[0] -and $first[1] -eq $last[1]) 'Anillo GeoJSON inválido.'
        }
    }
    Write-Host "$($row.name) (30$code) | $($row.id) | activo: $($row.isActive)"
}

$missing = [Guid]::NewGuid()
Assert-GeoStatus "/municipalities/$missing" 404
Assert-GeoStatus "/municipalities/$missing/boundary" 404
Assert-GeoStatus '/municipalities/id-invalido' 400
Assert-GeoStatus '/municipalities?includeInactive=incorrecto' 400
Assert-GeoStatus '/municipalities' 405 Post
Write-Host 'Pruebas HTTP de Geospatial aprobadas.'
