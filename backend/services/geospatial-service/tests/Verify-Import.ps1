param(
    [Parameter(Mandatory = $true)][string] $DataDirectory,
    [string] $BaseUrl = 'http://localhost:8080/api/geo'
)
$ErrorActionPreference = 'Stop'
$repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../../..')).ProviderPath
$data = (Resolve-Path -LiteralPath $DataDirectory).ProviderPath
$mount = '{0}:/import:ro' -f $data
$codes = @('038', '087')

function Read-MunicipalitySnapshot {
    $items = Invoke-RestMethod -Uri "$($BaseUrl.TrimEnd('/'))/municipalities?includeInactive=true" -TimeoutSec 15
    $details = foreach ($code in $codes) {
        $rows = @($items | Where-Object { $_.stateCode -eq '30' -and $_.municipalityCode -eq $code })
        if ($rows.Count -ne 1) { throw "La clave 30$code debe aparecer exactamente una vez." }
        $id = $rows[0].id
        Invoke-RestMethod -Uri "$($BaseUrl.TrimEnd('/'))/municipalities/$id" -TimeoutSec 15
    }
    return ($details | ConvertTo-Json -Depth 4 -Compress)
}

Push-Location -LiteralPath $repository
try {
    for ($run = 1; $run -le 2; $run++) {
        docker compose run --rm --no-deps --volume $mount geospatial-service import /import/30038.geojson /import/30087.geojson
        if ($LASTEXITCODE -ne 0) { throw "La importación $run falló." }
        $snapshot = Read-MunicipalitySnapshot
        if ($run -eq 1) { $before = $snapshot }
        elseif ($snapshot -cne $before) { throw 'La reimportación cambió el UUID, la actividad o las fechas.' }
    }
}
finally {
    Pop-Location
}
Write-Host 'Importación repetida sin duplicados ni cambios de UUID, actividad o timestamps.'
