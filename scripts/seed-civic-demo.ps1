#Requires -Version 5.1
[CmdletBinding()]
param(
    [ValidatePattern('^[A-Z0-9][A-Z0-9-]{2,23}$')][string] $Batch = 'CIVICO-01',
    [ValidateSet('citizen','community','xalapaManager','xalapaWorker','coatepecManager','coatepecWorker')]
    [string[]] $Actors = @(),
    [switch] $Apply
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repository = Split-Path -Parent $PSScriptRoot
$parseTokens = $null
$parseErrors = $null
$syntax = [System.Management.Automation.Language.Parser]::ParseFile(
    (Join-Path $PSScriptRoot 'bootstrap-municipal-admin.ps1'), [ref]$parseTokens, [ref]$parseErrors)
if ($parseErrors) { throw 'No se pudo cargar la protección de Docker local.' }
foreach ($definition in $syntax.FindAll({
    param($node)
    $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -in @('Invoke-LocalDocker', 'Get-LocalDeployment')
}, $false)) { . ([scriptblock]::Create($definition.Extent.Text)) }

function Get-SeedDeployment {
    $deployment = Get-LocalDeployment $repository
    $compose = @('--context', $deployment.Context, 'compose', '--project-directory', $repository,
        '-f', (Join-Path $repository 'compose.yml'), '-p', 'urbango')
    $ids = foreach ($name in @('api-gateway','identity-service','incident-service','geospatial-service','community-service','notification-service')) {
        $id = Invoke-LocalDocker ($compose + @('ps','-q','--status','running',$name))
        if ($id -isnot [string] -or $id -cnotmatch '^[a-f0-9]{12,64}$') { throw "Servicio no disponible: $name" }
        if ($name -ne 'api-gateway') {
            $check = @'
set -eu
test "$ASPNETCORE_ENVIRONMENT" = Development
test "${DOTNET_ENVIRONMENT:-Development}" = Development
case "$ConnectionStrings__Default" in
  "Host=postgres;Port=5432;Database=$1;"*) ;;
  *) exit 1 ;;
esac
'@
            Invoke-LocalDocker -Arguments @('--context',$deployment.Context,'exec','-i',$id,'sh','-c',"tr -d '\r' | sh -s -- $($name -replace '-service$','_db')") -StandardInput $check
        }
        $id
    }
    (@($deployment.Context, $deployment.Postgres) + $ids) -join ':'
}

if ($Apply -and 'citizen' -notin $Actors) { throw 'Para aplicar, selecciona el actor citizen dedicado a DEMO.' }
$before = Get-SeedDeployment
$inputData = @{ batch = $Batch.ToUpperInvariant(); sessions = @{}; mode = 'plan' }
$engine = Join-Path $PSScriptRoot 'seed-civic-demo.mjs'
$previousEncoding = $OutputEncoding
$OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
    foreach ($actor in $Actors | Select-Object -Unique) {
        $email = Read-Host "Correo de la cuenta dedicada ($actor)"
        $secret = Read-Host "Contraseña de la cuenta dedicada ($actor)" -AsSecureString
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
        try {
            $inputData.sessions[$actor] = @{
                mode = 'login'; actor = $actor
                credentials = @{ email = $email.Trim(); password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
            } | ConvertTo-Json -Depth 4 -Compress | node $engine
            if ($LASTEXITCODE -ne 0) { throw "Falló el inicio de sesión para $actor." }
            $inputData.sessions[$actor] = $inputData.sessions[$actor] | ConvertFrom-Json
        }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer); $secret.Dispose() }
    }
    $inputData | ConvertTo-Json -Depth 4 -Compress | node $engine
    if ($LASTEXITCODE -ne 0) { throw 'El diagnóstico no finalizó.' }
    if (-not $Apply) { return }
    if ((Read-Host "Confirma que todos los actores son cuentas dedicadas y que el entorno admite datos DEMO. Escribe APLICAR $($inputData.batch)") -cne "APLICAR $($inputData.batch)") {
        throw 'Operación cancelada.'
    }
    if ((Get-SeedDeployment) -cne $before) { throw 'Cambió el entorno local. Ejecuta nuevamente el diagnóstico.' }
    $inputData.mode = 'apply'
    $inputData | ConvertTo-Json -Depth 4 -Compress | node $engine
    if ($LASTEXITCODE -ne 0) { throw 'El lote no finalizó. Consulta el inventario y vuelve a usar el mismo identificador.' }
} finally {
    $inputData.sessions.Clear()
    $OutputEncoding = $previousEncoding
}
