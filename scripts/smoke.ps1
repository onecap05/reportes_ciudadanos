$ErrorActionPreference = 'Stop'
Write-Host "UrbanGo - pruebas de salud"
$urls = @(
  'http://localhost:8080/health',
  'http://localhost:8080/api/identity/health',
  'http://localhost:8080/api/incidents/health',
  'http://localhost:8080/api/geo/health',
  'http://localhost:8080/api/community/health',
  'http://localhost:8080/api/notifications/health'
)
foreach ($url in $urls) {
  $result = Invoke-RestMethod -Uri $url -Method Get
  Write-Host "OK: $url -> $($result.status)" -ForegroundColor Green
}
$encoded = [uri]::EscapeDataString('Se fue la luz en toda mi colonia')
$result = Invoke-RestMethod -Uri "http://localhost:8080/api/incidents/categories/suggestions?text=$encoded"
Write-Host "Sugerencias:" ($result.suggestions | ConvertTo-Json -Depth 5)
