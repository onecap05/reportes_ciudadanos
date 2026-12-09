#Requires -Version 5.1
[CmdletBinding()]
param([switch] $CrearPrimerAdmin)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repository = Split-Path -Parent $PSScriptRoot
# Reuse the local-only guards from the existing approved bootstrap.
$tokens = $null; $errors = $null
$legacy = Join-Path $PSScriptRoot 'bootstrap-municipal-admin.ps1'
$syntax = [System.Management.Automation.Language.Parser]::ParseFile($legacy, [ref]$tokens, [ref]$errors)
if ($errors) { throw 'No se pudo comprobar Docker local.' }
foreach ($definition in $syntax.FindAll({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -in @('Invoke-LocalDocker','Get-LocalDeployment') }, $false)) { . ([scriptblock]::Create($definition.Extent.Text)) }
$deployment = Get-LocalDeployment $repository
function Get-AdminCount {
    $sql = 'SELECT count(*) FROM public.system_administrators;'
    $command = 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d identity_db -f -'
    $result = Invoke-LocalDocker -Arguments @('--context',$deployment.Context,'exec','-i',$deployment.Postgres,'sh','-ec',$command) -StandardInput $sql
    if ($result -isnot [string] -or $result -notmatch '^\d+$') { throw 'No se pudo determinar si existe un administrador general.' }
    return [int]$result
}
if ((Get-AdminCount) -gt 0) {
    Write-Host 'Ya existe un administrador general. Inicia sesion con esa cuenta, no con la de encargado municipal.'
    Start-Process 'http://localhost:5173/admin'
    return
}
Write-Host 'Todavia no hay un administrador general. Debes registrar una cuenta dedicada y verificar el correo.'
if (-not $CrearPrimerAdmin) {
    Start-Process 'http://localhost:5173/registro'
    Write-Host 'Una vez que la cuenta tenga correo verificado, ejecuta: powershell -ExecutionPolicy Bypass -File .\scripts\abrir-administracion-local.ps1 -CrearPrimerAdmin'
    return
}
$email = Read-Host 'Correo de la cuenta dedicada ya verificada'
& (Join-Path $PSScriptRoot 'bootstrap-system-admin.ps1') -Email $email -Apply
if ((Get-AdminCount) -eq 0) { Write-Host 'No se habilito la cuenta. Revisa el diagnostico anterior.'; return }
Write-Host 'Entra con la cuenta de administrador general para preparar los municipios.'
Start-Process 'http://localhost:5173/admin'
