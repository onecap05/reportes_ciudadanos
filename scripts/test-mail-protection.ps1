$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$project = Join-Path $root 'backend/tests/UrbanGo.MailProtection.Checks/UrbanGo.MailProtection.Checks.csproj'
dotnet run --project $project
if ($LASTEXITCODE -ne 0) { throw 'Mail protection checks failed.' }
Write-Host 'Cryptographic checks passed. Test real SMTP and browser flows separately.'
