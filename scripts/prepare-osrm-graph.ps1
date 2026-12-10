#Requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Extract,
    [Parameter(Mandatory)][string] $Source,
    [string] $OutputDirectory
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($OutputDirectory)) {
    $OutputDirectory = Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) '.local/osrm'
}
$image = 'ghcr.io/project-osrm/osrm-backend:v26.11.0-debian'
$extractFile = Get-Item -LiteralPath $Extract
if ($extractFile.PSIsContainer -or $extractFile.Length -eq 0 -or $extractFile.Name -notmatch '\.osm(\.pbf)?$') {
    throw 'Provide a nonempty local OpenStreetMap .osm.pbf or .osm file.'
}
if (Test-Path -LiteralPath $OutputDirectory) {
    throw 'Choose a new output directory to preserve the existing extract and graph.'
}
$output = New-Item -ItemType Directory -Path $OutputDirectory
$extension = if ($extractFile.Name.EndsWith('.pbf', [StringComparison]::OrdinalIgnoreCase)) { '.osm.pbf' } else { '.osm' }
$inputName = 'xalapa-coatepec' + $extension
Copy-Item -LiteralPath $extractFile.FullName -Destination (Join-Path $output.FullName $inputName)
$mount = "type=bind,source=$($output.FullName),target=/data"

function Run-Osrm([string[]] $Arguments) {
    docker run --rm --network none --cpus 2 --memory 2g --mount $mount $image @Arguments
    if ($LASTEXITCODE -ne 0) { throw "OSRM failed during $($Arguments[0]). See $($output.FullName)." }
}

Run-Osrm @('osrm-extract', '-p', '/opt/car.lua', '-t', '2', "/data/$inputName")
Run-Osrm @('osrm-partition', '-t', '2', '/data/xalapa-coatepec.osrm')
Run-Osrm @('osrm-customize', '-t', '2', '/data/xalapa-coatepec.osrm')

[ordered] @{
    source = $Source
    originalFile = $extractFile.Name
    sha256 = (Get-FileHash -LiteralPath (Join-Path $output.FullName $inputName) -Algorithm SHA256).Hash
    attribution = 'OpenStreetMap contributors (ODbL) - https://www.openstreetmap.org/copyright'
    image = $image
    algorithm = 'mld'
    profile = 'car'
    preparedAtUtc = [DateTimeOffset]::UtcNow.ToString('O')
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $output.FullName 'graph-provenance.json') -Encoding UTF8
Write-Host "OSRM graph prepared at $($output.FullName)"
