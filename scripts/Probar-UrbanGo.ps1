#Requires -Version 5.1
<#
UrbanGo - Ejecutor versionado de pruebas integrales
Ejecutar desde la raiz de reportes_ciudadanos. Utiliza tests/integrales del repositorio.
No modifica codigo, .env, Git ni los volumenes originales.
Por defecto realiza pruebas automatizadas y prepara revision manual.
-SinManual: solo automatizadas. -SinNavegador: omite Chrome.
-SoloLocales: compilacion/unitarias sin detener el sistema original.
-Comprobar: valida las fuentes, matrices y pruebas unitarias DEMO sin Docker.
-DatosInegi: directorio opcional con 30038.geojson y 30087.geojson.
#>
[CmdletBinding()]
param(
 [string]$Repositorio,
 [switch]$Comprobar,
 [switch]$SinNavegador,
 [switch]$SoloLocales,
 [switch]$SinManual,
 [string]$DatosInegi,
 [string]$GrafoOsrm
)
$ErrorActionPreference = 'Stop'
# Resolve the location only after parameter binding. Works on Windows PowerShell 5.1.
if ([string]::IsNullOrWhiteSpace($Repositorio)) {
 $scriptFile = $MyInvocation.MyCommand.Path
 if (![string]::IsNullOrWhiteSpace($scriptFile)) {
   $Repositorio = Split-Path -Parent (Split-Path -Parent $scriptFile)
 } else { $Repositorio = (Get-Location).Path }
}
$repo = (Resolve-Path -LiteralPath $Repositorio).Path
if (!(Test-Path -LiteralPath (Join-Path $repo 'compose.yml'))) { throw 'Ejecuta desde la raiz de UrbanGo o indica -Repositorio.' }
if (!(Get-Command node -ErrorAction SilentlyContinue)) { throw 'Instala Node.js 22 o superior y abre otra terminal.' }
$nodeVersion = (& node --version | Select-Object -First 1)
if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+)\.') { throw 'No se pudo obtener la version de Node.js.' }
$major = [int]$Matches[1]
if ($major -lt 22) { throw 'Se requiere Node.js 22 o superior.' }
$folder = Join-Path $repo 'tests/integrales'
$runner = Join-Path $folder 'runner.mjs'
$required = @(
 'compose.yml','frontend/package.json','frontend/package-lock.json',
 'frontend/tests/pwa-browser.mjs','frontend/tests/admin-browser.mjs',
 'scripts/smoke.ps1','scripts/test-seed-civic-demo.mjs','scripts/seed-civic-demo.mjs','scripts/civic-demo-card.png',
 'scripts/test-system-administration.mjs',
 'tests/integrales/runner.mjs','tests/integrales/casos-adicionales.mjs','tests/integrales/README.md',
 'tests/integrales/Matriz-CU.csv','tests/integrales/Pruebas-Adicionales.csv',
 'backend/tests/UrbanGo.MailProtection.Checks/UrbanGo.MailProtection.Checks.csproj',
 'backend/services/incident-service/tests/UrbanGo.Incident.Tests/UrbanGo.Incident.Tests.csproj',
 'backend/services/incident-service/tests/ComposeFixtures.mjs',
 'backend/services/incident-service/tests/Verify-CitizenReports.mjs',
 'backend/services/incident-service/tests/Verify-EvidenceAndDuplicates.mjs',
 'backend/services/incident-service/tests/Verify-MunicipalWorkflow.mjs',
 'backend/services/community-service/tests/Verify-CommunityIntegration.mjs',
 'backend/services/community-service/database/001-community.sql',
 'backend/services/community-service/database/002-community-abuse.sql',
 'backend/services/notification-service/database/001-notifications.sql',
 'backend/services/geospatial-service/tests/Verify-Database.sql',
 'backend/services/geospatial-service/tests/Verify-Api.ps1',
 'backend/services/geospatial-service/tests/Verify-LocationValidation.ps1',
 'backend/services/geospatial-service/tests/Verify-DuplicateDetection.ps1',
 'backend/services/geospatial-service/tests/Verify-ClusterAnalysis.ps1',
 'backend/services/geospatial-service/tests/Verify-GeospatialIntegration.ps1',
 'backend/services/geospatial-service/tests/Verify-IncidentSpatialProjection.ps1',
 'backend/services/geospatial-service/tests/Verify-Import.ps1'
)
foreach ($relative in $required) {
 if (!(Test-Path -LiteralPath (Join-Path $repo $relative) -PathType Leaf)) { throw "Falta $relative en el repositorio." }
}
foreach ($relative in $required | Where-Object { $_.EndsWith('.mjs') }) {
 & node --check (Join-Path $repo $relative)
 if ($LASTEXITCODE -ne 0) { throw "Error de sintaxis: $relative" }
}
$cases = @(Import-Csv -LiteralPath (Join-Path $folder 'Matriz-CU.csv'))
$expectedIds = @(1..72 | ForEach-Object { 'CU-{0:D2}' -f $_ })
if ($cases.Count -ne 72 -or @(Compare-Object $expectedIds @($cases.ID)).Count -ne 0) { throw 'La matriz no contiene exactamente CU-01 a CU-72.' }
$extra = @(Import-Csv -LiteralPath (Join-Path $folder 'Pruebas-Adicionales.csv'))
if ($extra.Count -ne 18) { throw 'La matriz adicional no contiene las 18 comprobaciones.' }
Write-Host "PRECHECK OK: fuentes, sintaxis JS, 72 CU y 18 pruebas adicionales. Repositorio: $repo"
if ($Comprobar) {
 Push-Location -LiteralPath $repo
 try {
   & node --test (Join-Path $repo 'scripts/test-seed-civic-demo.mjs')
   $unitExit = $LASTEXITCODE
 } finally { Pop-Location }
 exit $unitExit
}
if (!(Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Instala e inicia Docker Desktop.' }
& docker compose version
if ($LASTEXITCODE -ne 0) { throw 'Docker Compose no esta disponible.' }
# Consultar el motor (no el cliente) y guardar el codigo de salida inmediatamente.
$dockerExe = (Get-Command docker.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$dockerOutput = @(& $dockerExe version --format '{{.Server.Os}}')
$dockerExit = $LASTEXITCODE
$dockerLines = @($dockerOutput | ForEach-Object { ([string]$_).Trim().TrimStart([char]0xFEFF).Trim().ToLowerInvariant() })
if ($dockerExit -ne 0) { throw "Docker no responde (codigo $dockerExit). Ejecuta docker version y revisa el motor." }
if ($dockerLines -notcontains 'linux') { throw ('El motor Docker no confirma Linux. Salida: ' + ($dockerLines -join ' | ')) }
Write-Host 'DOCKER OK: motor Linux disponible.'
if (!$SoloLocales) {
 Write-Host 'Las pruebas usan los puertos locales de UrbanGo. El original se detendra temporalmente DESPUES de compilar el laboratorio.'
 Write-Host 'Se usaran bases, cuentas y volumenes exclusivos de prueba, con Mailpit.'
 Write-Host 'No se borraran los datos originales ni se modificara .env.'
 Write-Host 'Al terminar se restauraran los contenedores que estaban activos. No cierres la terminal.'
 if ((Read-Host 'Escribe PROBAR para iniciar') -cne 'PROBAR') { throw 'Cancelado sin cambios.' }
}
$mutex = New-Object System.Threading.Mutex($false, 'Local\UrbanGoQA-Runner')
$owned = $false
$code = 1
try {
 try { $owned = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $owned = $true }
 if (!$owned) { throw 'Ya hay otro runner UrbanGo en ejecucion.' }
 $runnerArgs = @($runner,$repo)
 if ($SinNavegador) { $runnerArgs += '--no-browser' }
 if ($SoloLocales) { $runnerArgs += '--local-only' }
 if (!$SinManual -and !$SoloLocales) { $runnerArgs += '--manual' }
 if ($DatosInegi) { $runnerArgs += @('--inegi',(Resolve-Path -LiteralPath $DatosInegi).Path) }
 if ($GrafoOsrm) { $runnerArgs += @('--osrm-graph',(Resolve-Path -LiteralPath $GrafoOsrm).Path) }
 & node @runnerArgs
 $code = $LASTEXITCODE
 Write-Host "Codigo de salida: $code (0=sin fallos, 1=fallos, 2=bloqueos sin fallos)."
} finally {
 if ($owned) { $mutex.ReleaseMutex() }
 $mutex.Dispose()
}
exit $code
