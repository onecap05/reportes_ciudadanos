#Requires -Version 5.1
[CmdletBinding()]
param([Parameter(Mandatory)][string] $Email, [switch] $Apply)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$tokens = $null
$errors = $null
$legacy = Join-Path $PSScriptRoot 'bootstrap-municipal-admin.ps1'
$syntax = [System.Management.Automation.Language.Parser]::ParseFile($legacy, [ref]$tokens, [ref]$errors)
if ($errors) { throw 'No se pudo cargar la protección de Docker local.' }
foreach ($definition in $syntax.FindAll({
    param($node)
    $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -in @('Invoke-LocalDocker', 'Get-LocalDeployment')
}, $false)) { . ([scriptblock]::Create($definition.Extent.Text)) }

$Email = $Email.Trim()
if ($Email.Length -gt 254 -or $Email -notmatch '^[^\s@]+@[^\s@]+$') { throw 'Indica un correo válido.' }
$repository = Split-Path -Parent $PSScriptRoot
$deployment = Get-LocalDeployment $repository
$hex = [BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes($Email.ToUpperInvariant())).Replace('-', '')
$sql = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'bootstrap-system-admin.sql') -Raw
function Invoke-SystemBootstrap([guid] $Expected) {
    $mode = ($Expected -ne [guid]::Empty).ToString().ToLowerInvariant()
    $inputSql = "\set email_hex $hex`n\set expected_id $Expected`n\set apply $mode`n$sql"
    $postgres = 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d identity_db -f -'
    (Invoke-LocalDocker -Arguments @('--context', $deployment.Context, 'exec', '-i', $deployment.Postgres, 'sh', '-ec', $postgres) -StandardInput $inputSql) | ConvertFrom-Json
}

$preview = Invoke-SystemBootstrap ([guid]::Empty)
Write-Host "Diagnóstico: $($preview.status)"
if ($preview.status -ne 'ready' -or -not $Apply) { return }
if ((Read-Host 'Confirma que es la cuenta dedicada. Escribe APROVISIONAR-ADMIN') -cne 'APROVISIONAR-ADMIN') {
    throw 'Operación cancelada.'
}
$confirmed = Get-LocalDeployment $repository
if ($confirmed.Context -ne $deployment.Context -or $confirmed.Postgres -ne $deployment.Postgres) {
    throw 'Cambió la instancia local. Vuelve a realizar el diagnóstico.'
}
$result = Invoke-SystemBootstrap ([guid]$preview.accountId)
if ($result.status -ne 'applied') { throw "Aprovisionamiento rechazado: $($result.status)" }
Write-Host 'Primer ADMIN habilitado. Inicia sesión de nuevo.'
