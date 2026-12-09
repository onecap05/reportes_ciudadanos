#Requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Email,
    [Parameter(Mandatory)][guid] $MunicipalityId,
    [switch] $Apply
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Invoke-LocalDocker {
    param([string[]] $Arguments, [string] $StandardInput)
    if ($PSBoundParameters.ContainsKey('StandardInput')) {
        $output = $StandardInput | docker @Arguments
    } else {
        $output = docker @Arguments
    }
    if ($LASTEXITCODE -ne 0) { throw 'Failed to verify or query the local UrbanGo Docker services.' }
    $output
}

function Assert-ActiveMunicipality($Municipality, [guid] $Id) {
    if ($Municipality.id -ne $Id.ToString() -or $Municipality.isActive -isnot [bool] -or -not $Municipality.isActive) {
        throw 'The selected municipality is inactive or does not match the Geospatial response.'
    }
    if ([string]::IsNullOrWhiteSpace($Municipality.name)) { throw 'Invalid municipality name in Geospatial.' }
}

function Get-ActiveMunicipality([guid] $Id) {
    $url = "http://127.0.0.1:8080/api/geo/municipalities/$Id"
    # Use literal loopback and disable redirects and proxying.
    Add-Type -AssemblyName System.Net.Http
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.AllowAutoRedirect = $false
    $handler.UseProxy = $false
    $client = New-Object System.Net.Http.HttpClient -ArgumentList $handler
    try {
        $client.Timeout = [TimeSpan]::FromSeconds(8)
        $response = $client.GetAsync($url).GetAwaiter().GetResult()
        try {
            if ([int]$response.StatusCode -eq 404) { throw 'Municipality not found in Geospatial.' }
            if (-not $response.IsSuccessStatusCode) { throw 'Could not verify the municipality in Geospatial.' }
            $municipality = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
            Assert-ActiveMunicipality $municipality $Id
            return $municipality
        } finally { $response.Dispose() }
    } finally { $client.Dispose() }
}

function Get-LocalDeployment([string] $Repository) {
    if ($env:DOCKER_HOST) { throw 'Unset DOCKER_HOST. Only a local Docker socket is supported.' }
    $context = Invoke-LocalDocker -Arguments @('context', 'show')
    $endpoint = Invoke-LocalDocker -Arguments @('context', 'inspect', $context, '--format', '{{.Endpoints.docker.Host}}')
    if ($endpoint -cnotmatch '^(npipe:////[.]/pipe/(docker_engine|dockerDesktopLinuxEngine)|unix:///var/run/docker[.]sock)$') {
        throw 'This Docker context is not local. Only standard local Docker sockets are supported.'
    }
    $configuration = Join-Path $repository 'compose.yml'
    $pathComparison = if ($env:OS -eq 'Windows_NT') { [StringComparison]::OrdinalIgnoreCase } else { [StringComparison]::Ordinal }
    $compose = @('--context', $context, 'compose', '--project-directory', $repository,
        '-f', $configuration, '-p', 'urbango')
    $services = @{}
    foreach ($service in @('postgres', 'identity-service', 'api-gateway')) {
        $container = Invoke-LocalDocker -Arguments ($compose + @('ps', '-q', '--status', 'running', $service))
        if ($container -isnot [string] -or $container -cnotmatch '^[0-9a-f]{12,64}$') {
            throw "Expected one running Compose container for $service."
        }
        $labels = Invoke-LocalDocker -Arguments @('--context', $context, 'inspect', '--format', '{{json .Config.Labels}}', $container) | ConvertFrom-Json
        if (-not [string]::Equals($labels.'com.docker.compose.project.config_files', $configuration, $pathComparison)) {
            throw "The $service container was not started with this repository's development compose.yml."
        }
        $services[$service] = $container
    }
    $ports = Invoke-LocalDocker -Arguments @('--context', $context, 'port', $services['api-gateway'], '8080/tcp')
    if ($ports -isnot [string] -or $ports -cne '127.0.0.1:8080') {
        throw 'The UrbanGo Gateway must be bound exclusively to 127.0.0.1:8080.'
    }
    $verifyIdentity = @'
set -eu
test "$ASPNETCORE_ENVIRONMENT" = Development
test "${DOTNET_ENVIRONMENT:-Development}" = Development
case "$ConnectionStrings__Default" in
  'Host=postgres;Port=5432;Database=identity_db;'*) ;;
  *) exit 1 ;;
esac
'@
    Invoke-LocalDocker -Arguments @('--context', $context, 'exec', '-i', $services['identity-service'], 'sh', '-c', "tr -d '\r' | sh -s") -StandardInput $verifyIdentity
    @{ Context = $context; Postgres = $services['postgres'] }
}

function Invoke-IdentityBootstrap($Deployment, [guid] $ExpectedAccount = [guid]::Empty) {
    # Encode the normalized email for lossless stdin transport in both PowerShell 5.1 and 7.
    # psql binds it as a PostgreSQL parameter alongside the UUID and mode.
    $emailHex = [BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes($Email.ToUpperInvariant())).Replace('-', '')
    $applyValue = ($ExpectedAccount -ne [guid]::Empty).ToString().ToLowerInvariant()
    $sql = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'bootstrap-municipal-admin.sql') -Raw)
    $inputSql = "\set email_hex $emailHex`n\set municipality $MunicipalityId`n\set apply $applyValue`n\set expected_id $ExpectedAccount`n$sql"
    $postgres = 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d identity_db -f -'
    $result = Invoke-LocalDocker -Arguments @('--context', $Deployment.Context, 'exec', '-i', $Deployment.Postgres, 'sh', '-ec', $postgres) -StandardInput $inputSql
    $result | ConvertFrom-Json
}

function Assert-Eligible($Result) {
    switch ($Result.status) {
        'ready' { return }
        'not_found' { throw 'Identity account not found.' }
        'inactive' { throw 'The Identity account is inactive.' }
        'unverified' { throw 'The account must verify its email through Identity first.' }
        'central_administration' { throw 'Use bootstrap-system-admin.ps1 and invite staff through /admin.' }
        'account_changed' { throw 'The account changed after the preview. Run a fresh preview.' }
        'duplicate' { throw 'This account already has the municipal role. Use /municipio/personal.' }
        'administrator_exists' { throw 'This municipality already has a municipal assignment. Use /municipio/personal or recover the existing administrator.' }
        default { throw 'Unexpected response from Identity PostgreSQL.' }
    }
}

$Email = $Email.Trim()
if ($Email.Length -gt 254 -or $Email -notmatch '^[^\s@]+@[^\s@]+$' -or $MunicipalityId -eq [guid]::Empty) {
    throw 'Provide an account email and a non-empty municipality UUID.'
}

$repository = Split-Path -Parent $PSScriptRoot
$deployment = Get-LocalDeployment $repository
$municipality = Get-ActiveMunicipality $MunicipalityId
$preview = Invoke-IdentityBootstrap $deployment
Write-Host "Municipality: $($municipality.name) ($MunicipalityId)"
Write-Host "Existing assignments (including inactive accounts): municipal=$($preview.administrators), worker=$($preview.workers)"
Assert-Eligible $preview
Write-Host "Eligible Identity account ID: $($preview.accountId)"
if (-not $Apply) {
    Write-Host 'Read-only preview. No permissions changed.'
    return
}

$confirm = Read-Host "Grant role municipal to this account in $($municipality.name)? Type APROVISIONAR to confirm"
if ($confirm -cne 'APROVISIONAR') { throw 'Cancelled. No permissions changed.' }
$confirmedDeployment = Get-LocalDeployment $repository
if ($confirmedDeployment.Context -ne $deployment.Context -or $confirmedDeployment.Postgres -ne $deployment.Postgres) {
    throw 'The local PostgreSQL container changed after the preview. Run a fresh preview.'
}
$null = Get-ActiveMunicipality $MunicipalityId
$applied = Invoke-IdentityBootstrap $confirmedDeployment ([guid]$preview.accountId)
if ($applied.status -ne 'applied') { Assert-Eligible $applied; throw 'The assignment was not confirmed.' }
Write-Host "Municipal role assigned at $($applied.assignedAt). Sign in again to load the new permissions."
