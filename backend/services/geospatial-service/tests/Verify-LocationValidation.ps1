param(
    [string] $BaseUrl = 'http://localhost:8080/api/geo',
    [ValidateRange(1, 65535)][int] $OfflinePort = 18081
)
$ErrorActionPreference = 'Stop'
$repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../../..')).ProviderPath
$url = "$($BaseUrl.TrimEnd('/'))/locations/validate"

function Assert-Location($Condition, [string] $Message) {
    if (!$Condition) { throw $Message }
}

function Invoke-GeoSql([string] $Sql) {
    $output = $Sql | docker compose exec -T postgres sh -c 'exec psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d geospatial_db'
    if ($LASTEXITCODE -ne 0) { throw 'Falló la consulta de verificación a geospatial_db.' }
    return ($output -join [Environment]::NewLine)
}

function Assert-GeoPost([string] $Uri, [string] $Body, [int] $Status, [string] $ContentType = 'application/json') {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $Uri -Method Post -Body $Body -ContentType $ContentType -TimeoutSec 15
        $actual = [int]$response.StatusCode
        $content = $response.Content
    } catch {
        $response = $_.Exception.Response
        if (!$response) { throw }
        $actual = [int]$response.StatusCode
        $content = $_.ErrorDetails.Message
        if (!$content -and $response.PSObject.Methods['GetResponseStream']) {
            $stream = $response.GetResponseStream()
            if ($stream) {
                $reader = [IO.StreamReader]::new($stream)
                try { $content = $reader.ReadToEnd() } finally { $reader.Dispose() }
            }
        }
    }
    Assert-Location ($actual -eq $Status) "Se esperaba HTTP $Status, llegó $actual para $Body."
    if ($content -is [byte[]]) { $content = [Text.Encoding]::UTF8.GetString($content) }
    Assert-Location (![string]::IsNullOrWhiteSpace($content)) "HTTP $Status no devolvió un cuerpo JSON."
    return ($content | ConvertFrom-Json)
}

Push-Location -LiteralPath $repository
try {
    $fixtures = Invoke-GeoSql (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'Location-Fixtures.sql')) |
        ConvertFrom-Json
    foreach ($key in '30038', '30087', 'outside', 'boundary', 'shared') {
        Assert-Location ($fixtures.$key.body -and $fixtures.$key.body -notmatch 'null') "No se encontró el punto $key en PostGIS."
    }

    foreach ($code in '30038', '30087') {
        $point = $fixtures.$code
        $result = Assert-GeoPost $url $point.body 200
        Assert-Location ($result.valid -eq $true -and $result.reason -eq 'inside' -and
            $result.municipality.id -eq $point.id -and $result.municipality.name -eq $point.name -and
            $result.municipality.stateCode -eq '30' -and $result.municipality.municipalityCode -eq $code) "Interior de $code incorrecto."
        Write-Host "Interior de $($point.name) confirmado con su UUID real."
    }

    $otherId = $fixtures.'30038'.id
    $untrusted = $fixtures.'30087'.body.TrimEnd() -replace '}$', (',"municipalityId":"' + $otherId + '"}')
    $actual = Assert-GeoPost $url $untrusted 200
    Assert-Location ($actual.municipality.id -eq $fixtures.'30087'.id) 'Se utilizó el UUID proporcionado por el cliente.'

    $outside = Assert-GeoPost $url $fixtures.outside.body 200
    Assert-Location ($outside.valid -eq $false -and $outside.reason -eq 'outside_coverage' -and
        $outside.PSObject.Properties['municipality'] -and $null -eq $outside.municipality) 'Resultado fuera de cobertura incorrecto.'

    $border = Assert-GeoPost $url $fixtures.boundary.body 200
    Assert-Location ($border.valid -eq $true -and $border.reason -eq 'boundary' -and
        $border.municipality.id -eq $fixtures.boundary.id) 'Frontera de un solo municipio incorrecta.'

    $shared = Assert-GeoPost $url $fixtures.shared.body 409
    Assert-Location ($shared.status -eq 409 -and $shared.reason -eq 'ambiguous_territory' -and
        $shared.matchType -eq 'boundary') 'La frontera compartida no produjo el conflicto territorial esperado.'
    Write-Host 'Fuera de cobertura, frontera única y frontera compartida comprobadas.'

    $rejected = @(
        @('{"latitude":90.0001,"longitude":-96.92}', 'latitude'),
        @('{"latitude":19.53,"longitude":-180.0001}', 'longitude'),
        @('{"longitude":-96.92}', 'latitude'),
        @('{"latitude":19.53}', 'longitude'),
        @('{"latitude":19.53,"longitude":null}', 'longitude'),
        @('{"latitude":null,"longitude":-96.92}', 'latitude'),
        @('{"latitude":"19.53","longitude":-96.92}', 'body'),
        @('{"latitude":19.53,"longitude":false}', 'body'),
        @('{"latitude":1e309,"longitude":-96.92}', 'latitude'),
        @('{"latitude":NaN,"longitude":-96.92}', 'body'),
        @('{"latitude":', 'body'),
        @('null', 'body'),
        @('[]', 'body')
    )
    foreach ($test in $rejected) {
        $problem = Assert-GeoPost $url $test[0] 400
        Assert-Location ($problem.status -eq 400 -and $problem.errors.PSObject.Properties[$test[1]]) "Problema de validación incorrecto para $($test[0])."
    }
    $wrongType = Assert-GeoPost $url $fixtures.'30087'.body 400 'text/plain'
    Assert-Location ($wrongType.errors.body) 'Se aceptó un cuerpo con Content-Type incorrecto.'
    $encodingResponse = @(curl.exe -sS --max-time 15 -H 'Content-Type: application/json; charset=unknown' --data '{}' -w '\n%{http_code}' $url)
    Assert-Location ($LASTEXITCODE -eq 0 -and $encodingResponse[-1] -eq '400') 'La codificación desconocida debe devolver HTTP 400.'
    Assert-Location (($encodingResponse[0] | ConvertFrom-Json).errors.body) 'La codificación desconocida omitió el error de cuerpo.'
    Write-Host 'Rangos, finitud, campos faltantes, nulos, tipos y JSON inválido comprobados.'

    $id = ([Guid]$fixtures.'30038'.id).ToString()
    $detailUrl = "$($BaseUrl.TrimEnd('/'))/municipalities/$id"
    $original = Invoke-RestMethod -Uri $detailUrl -TimeoutSec 15
    Assert-Location ($original.isActive) 'Coatepec debe estar activo al iniciar esta comprobación local.'
    $change = 'UPDATE public.municipalities SET "IsActive" = {0} WHERE "Id" = ''{1}''::uuid;'
    try {
        # Only change the flag, so the test restores the exact persisted timestamps as well.
        $null = Invoke-GeoSql ($change -f 'false', $id)
        foreach ($point in @($fixtures.'30038', $fixtures.boundary)) {
            $inactive = Assert-GeoPost $url $point.body 200
            Assert-Location ($inactive.valid -eq $false -and $inactive.reason -eq 'inactive_municipality' -and
                $inactive.PSObject.Properties['municipality'] -and $null -eq $inactive.municipality) 'Se aceptó un municipio inactivo.'
            if ($point -eq $fixtures.boundary) {
                Assert-Location ($inactive.onBoundary) 'El resultado inactivo omitió el indicador de frontera.'
            }
        }
        $stillShared = Assert-GeoPost $url $fixtures.shared.body 409
        Assert-Location ($stillShared.reason -eq 'ambiguous_territory') 'El estado de actividad resolvió indebidamente un empate.'
    } finally {
        $null = Invoke-GeoSql ($change -f 'true', $id)
    }
    $restored = Invoke-RestMethod -Uri $detailUrl -TimeoutSec 15
    Assert-Location ((ConvertTo-Json $original -Compress) -ceq (ConvertTo-Json $restored -Compress)) 'No se restauró el estado original.'
    Write-Host 'Municipio inactivo y restauración del estado comprobados.'

    $name = 'urbango-geo-phase2-test-' + [Guid]::NewGuid().ToString('N')
    $binding = '127.0.0.1:{0}:8080' -f $OfflinePort
    docker compose run -d --rm --no-deps --name $name --publish $binding -e 'RabbitMq__ConsumeGeospatial=false' -e 'ConnectionStrings__Default=Host=127.0.0.1;Port=1;Database=geospatial_db;Timeout=1' geospatial-service | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Falló la instancia aislada para probar la caída de PostgreSQL.' }
    try {
        $offline = "http://localhost:$OfflinePort"
        curl.exe -f -s --retry 10 --retry-delay 1 --retry-all-errors --max-time 2 "$offline/health" | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'La instancia aislada no respondió en /health.' }
        $problem = Assert-GeoPost "$offline/locations/validate" $fixtures.'30087'.body 503
        Assert-Location ($problem.status -eq 503 -and $problem.title) 'La caída de PostgreSQL no produjo un error estructurado.'
    } finally {
        docker stop $name | Out-Null
    }
    Write-Host 'Caída de PostgreSQL comprobada con una instancia aislada.'
} finally {
    Pop-Location
}
