# Apply the existing Identity, Community, and Notification schemas to local Compose.
$ErrorActionPreference = 'Stop'
$repository = Split-Path -Parent $PSScriptRoot
$identitySql = New-TemporaryFile
$previousConnection = $env:ConnectionStrings__Default
$previousSigningKey = $env:Jwt__SigningKey
Push-Location -LiteralPath $repository

function Apply-Schema([string] $Database, [string] $Path) {
    $command = 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d ' + $Database
    Get-Content -LiteralPath $Path -Raw | docker compose exec -T postgres sh -c $command
    if ($LASTEXITCODE -ne 0) { throw "Falló la aplicación del esquema de $Database." }
}

try {
    # EF starts the design-time host to read the model. Script generation has no database connection.
    $env:ConnectionStrings__Default = 'Host=localhost;Database=identity_db;Username=design_time'
    $designTimeKey = New-Object byte[] 32
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $generator.GetBytes($designTimeKey) } finally { $generator.Dispose() }
    $env:Jwt__SigningKey = [Convert]::ToBase64String($designTimeKey)
    $identity = 'backend/services/identity-service/src'
    $efOptions = @('ef', 'migrations', 'script', '--idempotent',
        '--project', "$identity/UrbanGo.Identity.Infrastructure",
        '--startup-project', "$identity/UrbanGo.Identity.Api", '--output', $identitySql.FullName)
    dotnet @efOptions
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo generar el esquema de Identity.' }

    Apply-Schema 'identity_db' $identitySql.FullName
    Apply-Schema 'community_db' 'backend/services/community-service/database/001-community.sql'
    Apply-Schema 'notification_db' 'backend/services/notification-service/database/001-notifications.sql'
}
finally {
    $env:ConnectionStrings__Default = $previousConnection
    $env:Jwt__SigningKey = $previousSigningKey
    Pop-Location
    Remove-Item -LiteralPath $identitySql.FullName
}
