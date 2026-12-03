$ErrorActionPreference = 'Stop'

$repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../../..')).ProviderPath
$dataDirectory = Join-Path ([IO.Path]::GetTempPath()) ('urbango-inegi-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dataDirectory | Out-Null

foreach ($code in '30038', '30087') {
    $url = "https://gaia.inegi.org.mx/wscatgeo/v2/geo/mgem/$code"
    $file = Join-Path $dataDirectory "$code.geojson"
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $file -TimeoutSec 60
    $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
    Write-Host "$code | $url | $([DateTimeOffset]::UtcNow.ToString('O')) | SHA-256 $hash"
}

Push-Location -LiteralPath $repository
try {
    $mount = '{0}:/import:ro' -f $dataDirectory
    docker compose run --rm --no-deps --volume $mount geospatial-service import /import/30038.geojson /import/30087.geojson
    if ($LASTEXITCODE -ne 0) { throw "La importación falló. Archivos en $dataDirectory." }
}
finally {
    Pop-Location
}
Write-Host "Archivos oficiales guardados en $dataDirectory."
