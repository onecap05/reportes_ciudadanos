# Run from repository root, against the local development gateway only.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$base = 'http://localhost:8080/api/identity'
$credential = Get-Credential -Message 'Cuenta verificada de UrbanGo (correo y contrasena)'
if ($null -eq $credential) { throw 'Prueba cancelada.' }
$clientHandler = [System.Net.Http.HttpClientHandler]::new()
$clientHandler.UseCookies = $false
$client = [System.Net.Http.HttpClient]::new($clientHandler)
$client.Timeout = [TimeSpan]::FromSeconds(20)
$cookie = $null
$grant = $null
function Check([bool]$ok,[string]$message) { if (-not $ok) { throw "FAIL: $message" }; Write-Host "OK $message" }
function Request([string]$path,[int]$expected,[string]$method='POST',$body=$null,[string]$token='',[string]$refresh='', [string]$origin='http://localhost:5173',[bool]$browser=$true) {
    $req = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::new($method), ($base+$path))
    try {
        if ($origin) { [void]$req.Headers.TryAddWithoutValidation('Origin',$origin) }
        if ($browser) { [void]$req.Headers.TryAddWithoutValidation('X-UrbanGo-Browser','1') }
        if ($token) { [void]$req.Headers.TryAddWithoutValidation('Authorization',"Bearer $token") }
        if ($refresh) { [void]$req.Headers.TryAddWithoutValidation('Cookie',"urbango_refresh=$refresh") }
        if ($null -ne $body) { $req.Content = [System.Net.Http.StringContent]::new(($body | ConvertTo-Json -Compress),[Text.Encoding]::UTF8,'application/json') }
        $res = $client.SendAsync($req).GetAwaiter().GetResult()
        try {
            Check ([int]$res.StatusCode -eq $expected) "$expected $path (actual $([int]$res.StatusCode))"
            $raw = $res.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            $set = if ($res.Headers.Contains('Set-Cookie')) { @($res.Headers.GetValues('Set-Cookie')) -join '; ' } else { '' }
            $cache = if ($res.Headers.Contains('Cache-Control')) { @($res.Headers.GetValues('Cache-Control')) -join '; ' } else { '' }
            $newCookie = if ($set -match 'urbango_refresh=([a-f0-9]{64})(?:;|$)') { $Matches[1] } else { '' }
            return @{ Body = $(if ($raw -and $res.Content.Headers.ContentType -and $res.Content.Headers.ContentType.MediaType -match 'json') { $raw | ConvertFrom-Json }); Set=$set; Cookie=$newCookie; Cache=$cache }
        } finally { $res.Dispose() }
    } finally { $req.Dispose() }
}
try {
    $null = Request '/browser/refresh' 403 -origin 'https://example.invalid'
    $null = Request '/browser/refresh' 403 -browser $false
    $null = Request '/browser/refresh' 401
    $credentials = @{email=$credential.UserName;password=$credential.GetNetworkCredential().Password}
    $login = Request '/browser/login' 200 -body $credentials
    $cookie = $login.Cookie
    $grant = $login.Body
    Check ([bool]$cookie -and [bool]$grant.accessToken) 'Cookie y JWT presentes'
    Check ($login.Set -match '(?i)httponly' -and $login.Set -match '(?i)samesite=strict' -and $login.Set -match '(?i)path=/api/identity/browser') 'Atributos de cookie'
    Check ($login.Cache -match 'no-store' -and $null -eq $grant.PSObject.Properties['refreshToken']) 'Sin refresh token en JSON; no-store'
    $me = Request '/me' 200 -method GET -token $grant.accessToken
    Check ($me.Body.id -eq $grant.userId) 'Perfil de la cuenta correcta'
    $old = $cookie
    $next = Request '/browser/refresh' 200 -refresh $cookie
    $cookie = $next.Cookie
    $grant = $next.Body
    Check ([bool]$cookie -and $cookie -ne $old -and $grant.userId -eq $me.Body.id -and $grant.sessionId -eq $login.Body.sessionId) 'Rotacion y misma familia de sesion'
    $null = Request '/browser/refresh' 401 -refresh $old
    $null = Request '/me' 401 -method GET -token $grant.accessToken
    Write-Host 'Replay detectado; se revoco la familia de prueba.'
    $login = Request '/browser/login' 200 -body $credentials
    $cookie = $login.Cookie
    $grant = $login.Body
    $null = Request '/browser/logout' 409 -refresh $cookie -body @{sessionId=[guid]::NewGuid().ToString()}
    $null = Request '/me' 200 -method GET -token $grant.accessToken
    $out = Request '/browser/logout' 204 -refresh $cookie -body @{sessionId=$grant.sessionId}
    Check ($out.Set -match 'urbango_refresh=;' -and $out.Set -match '(?i)path=/api/identity/browser') 'Cookie eliminada'
    $null = Request '/me' 401 -method GET -token $grant.accessToken
    $null = Request '/browser/refresh' 401 -refresh $cookie
    $cookie = $null
    $grant = $null
    $legacy = Request '/login' 200 -body $credentials -origin '' -browser $false
    try { Check ([bool]$legacy.Body.refreshToken) 'API anterior compatible con scripts'; $null = Request '/me' 200 -method GET -token $legacy.Body.accessToken }
    finally { $null = Request '/logout' 204 -token $legacy.Body.accessToken -origin '' -browser $false }
    Write-Host 'Pruebas principales de sesion de navegador completadas.'
} finally {
    if ($cookie -and $grant -and $grant.sessionId) {
        try { $null = Request '/browser/logout' 204 -refresh $cookie -body @{sessionId=$grant.sessionId} } catch { Write-Warning 'No se pudo limpiar la sesion de prueba.' }
    }
    $client.Dispose()
    Remove-Variable credentials,credential,cookie,grant,old,login,next,legacy -ErrorAction SilentlyContinue
}
