#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$bootstrap = Join-Path $PSScriptRoot 'bootstrap-municipal-admin.ps1'
$xalapa = '758e8050-dd8a-4d87-b831-8a690b2cbe8c'
$coatepec = '7ae8b850-8739-430e-b72e-622007b66c8b'
$target = 'a5ac7863-4962-4d57-a510-062b97908807'
$other = 'e86a1dd8-1115-4d2d-a717-9756ed36a81f'

function Assert-Rejected([scriptblock] $Action, [string] $Message) {
    try { & $Action } catch {
        if ($_.Exception.Message -like "*$Message*") { return }
        throw
    }
    throw "Expected rejection: $Message"
}

# Import only the guards and their dependencies. The provisioning entry point stays unused.
$tokens = $null
$errors = $null
$syntax = [System.Management.Automation.Language.Parser]::ParseFile($bootstrap, [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw 'Could not parse the provisioning tool.' }
$guards = $syntax.FindAll({
    param($node)
    $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
    $node.Name -in @('Invoke-LocalDocker', 'Get-LocalDeployment', 'Assert-ActiveMunicipality')
}, $false)
foreach ($guard in $guards) { . ([scriptblock]::Create($guard.Extent.Text)) }

$previousHost = $env:DOCKER_HOST
try {
    $env:DOCKER_HOST = 'tcp://192.0.2.1:2376'
    Assert-Rejected { & $bootstrap -Email 'missing@example.invalid' -MunicipalityId $xalapa } 'Unset DOCKER_HOST'
} finally { $env:DOCKER_HOST = $previousHost }
$deployment = Get-LocalDeployment (Split-Path -Parent $PSScriptRoot)
Assert-Rejected { & $bootstrap -Email 'missing@example.invalid' -MunicipalityId ([guid]::NewGuid()) } 'Municipality not found'
Assert-Rejected { Assert-ActiveMunicipality @{ id = $xalapa; isActive = $false; name = 'Xalapa' } $xalapa } 'inactive'
Write-Host 'PASS remote Docker override, nonexistent municipality, inactive municipality'

$dockerContext = @('--context', $deployment.Context)
$container = docker @dockerContext run --pull never --rm -d --network none --tmpfs /var/lib/postgresql/data `
    -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=identity_db postgis/postgis:17-3.7
if ($LASTEXITCODE -ne 0 -or $container -cnotmatch '^[0-9a-f]{64}$') { throw 'Could not start disposable PostgreSQL.' }

function Invoke-TemporarySql([string] $Sql) {
    Invoke-LocalDocker -Arguments ($dockerContext + @('exec', '-i', $container, 'psql', '-X', '-qAt',
        '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'identity_db', '-f', '-')) -StandardInput $Sql
}

function Assert-Status([string] $Email, [string] $Expected, [string] $Municipality = $xalapa,
    [string] $ExpectedAccount = '00000000-0000-0000-0000-000000000000') {
    $hex = [BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes($Email.ToUpperInvariant())).Replace('-', '')
    $applying = ($ExpectedAccount -ne '00000000-0000-0000-0000-000000000000').ToString().ToLowerInvariant()
    $parameters = "\set email_hex $hex`n\set municipality $Municipality`n\set apply $applying`n\set expected_id $ExpectedAccount`n"
    $result = Invoke-TemporarySql ($parameters + $sql) | ConvertFrom-Json
    if ($result.status -cne $Expected) { throw "Expected $Expected, got $($result.status)." }
    Write-Host "PASS PostgreSQL $Expected (write mode: $applying)"
}

try {
    $ready = $false
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        docker @dockerContext exec $container pg_isready -q -h 127.0.0.1 -U postgres -d identity_db
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Disposable PostgreSQL did not become ready.' }
    $null = Invoke-TemporarySql @"
CREATE TABLE users (
  "Id" uuid PRIMARY KEY, "NormalizedEmail" varchar(254) UNIQUE NOT NULL,
  "IsActive" boolean NOT NULL, "EmailVerified" boolean NOT NULL
);
CREATE TABLE municipal_role_assignments (
  "UserId" uuid REFERENCES users("Id") ON DELETE RESTRICT, "MunicipalityId" uuid,
  "Role" varchar(20) CHECK ("Role" IN ('municipal','worker')),
  "AssignedAt" timestamptz NOT NULL, "AssignedBy" uuid,
  PRIMARY KEY ("UserId","MunicipalityId","Role")
);
INSERT INTO users VALUES
  ('$target', 'TEST@EXAMPLE.INVALID', true, true),
  ('$other', 'OTHER@EXAMPLE.INVALID', true, true),
  ('76a23f18-9602-4cca-ba7c-d5d01ab05029', 'UNVERIFIED@EXAMPLE.INVALID', true, false),
  ('925f860e-57b2-49b7-883b-3ca78cf7bb31', 'INACTIVE@EXAMPLE.INVALID', false, true);
INSERT INTO municipal_role_assignments VALUES ('$other', '$coatepec', 'municipal', now(), NULL);
"@
    $sql = Get-Content (Join-Path $PSScriptRoot 'bootstrap-municipal-admin.sql') -Raw
    Assert-Status 'missing@example.invalid' 'not_found'
    Assert-Status "missing'@example.invalid" 'not_found'
    Assert-Status 'unverified@example.invalid' 'unverified'
    Assert-Status 'inactive@example.invalid' 'inactive'
    Assert-Status 'test@example.invalid' 'administrator_exists' $coatepec
    Assert-Status 'test@example.invalid' 'ready'
    if ((Invoke-TemporarySql 'SELECT count(*) FROM municipal_role_assignments;') -ne '1') {
        throw 'A read-only preview changed the fixtures.'
    }

    # Exercise the SQL write branch only inside this disposable, disconnected database.
    Assert-Status 'test@example.invalid' 'account_changed' $xalapa $other
    Assert-Status 'test@example.invalid' 'applied' $xalapa $target
    Assert-Status 'test@example.invalid' 'duplicate' $xalapa $target
    Assert-Status 'other@example.invalid' 'administrator_exists' $xalapa $other
    if ((Invoke-TemporarySql 'SELECT count(*) FROM municipal_role_assignments;') -ne '2') {
        throw 'Expected only the fixture and one new assignment.'
    }
} finally {
    docker @dockerContext stop --time 5 $container | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not stop test container $container." }
}
