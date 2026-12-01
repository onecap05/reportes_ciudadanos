# UrbanGo Geospatial Service · Fases 1 y 2

El servicio almacena áreas geoestadísticas municipales en PostgreSQL 17 y PostGIS. La API pública consulta municipios y valida coordenadas en operaciones de solo lectura. La importación y la activación de municipios se ejecutan con comandos administrativos del mismo ejecutable.

## Código y dependencias

| Capa | Archivos y responsabilidades |
| --- | --- |
| Domain | `Entities/Municipality.cs` valida el nombre, las claves INEGI y el `MultiPolygon` 2D en EPSG:4326. Mantiene el UUID, los timestamps y el estado de actividad. |
| Application | `Municipalities/` define consultas, contratos de respuesta y administración. `IGeospatialReadiness` define la sonda de disponibilidad. |
| Infrastructure | `Persistence/` contiene el `GeospatialDbContext`, la configuración, el repositorio, las migraciones y la consulta PostGIS de disponibilidad. `Import/InegiGeoJsonReader.cs` lee los archivos. |
| Api | Publica las rutas, valida parámetros, transforma geometrías a GeoJSON y despacha `migrate`, `import` y `set-active`. |

Dependencias directas de esta fase. EF Core Relational y Design 10.0.15, el complemento Npgsql EF Core para NetTopologySuite 10.0.4, NetTopologySuite 2.6.0 y GeoJSON4STJ 4.0.0.

La validación territorial usa `Domain/Locations/GeographicCoordinates.cs`, `Application/Locations/LocationValidation.cs`, `MunicipalityRepository.FindTerritorialMatchesAsync` y `Api/LocationValidationEndpoint.cs`. Reutiliza la migración y las dependencias espaciales existentes.

## Compilar, iniciar y migrar con Docker

Ejecuta los comandos desde la raíz del repositorio. En una instalación existente, reutiliza su `.env`.

~~~powershell
dotnet build backend/UrbanGo.slnx
docker compose config --quiet

# Si el stack aún no está arriba, inicia sus dependencias con docker compose up -d.
docker compose up -d --build --no-deps geospatial-service
docker compose exec -T geospatial-service dotnet UrbanGo.Geospatial.Api.dll migrate
~~~

El comando `migrate` aplica las migraciones pendientes exclusivamente a `geospatial_db`, usando `ConnectionStrings__Default` de Compose. La migración inicial declara PostGIS y crea `public.municipalities` con clave primaria UUID, restricción única para los códigos INEGI, columna `geometry(MultiPolygon,4326)`, comprobaciones de nombre, claves y topología, e índice GiST sobre `Boundary`.

La API inicia independientemente de la conexión. El proceso informa `/health` mientras `/ready` devuelve HTTP 503 si la base, PostGIS o la tabla aún no están disponibles. Separa el rol de migración del rol de lectura si se despliega con usuarios de base de datos distintos.

## Fuente oficial e importación

Se usó el [servicio vectorial del Catálogo Único de Claves Geoestadísticas del INEGI](https://www.inegi.org.mx/servicios/catalogounico/), versión `v2`, consultado el **1 de diciembre de 2026 UTC**. El servicio web es dinámico y sus respuestas consultadas carecen de un campo de edición cartográfica. Las huellas identifican los archivos recibidos para esta carga.

| Municipio | CVEGEO y descarga | SHA-256 de la carga verificada |
| --- | --- | --- |
| Coatepec, Veracruz | [30038](https://gaia.inegi.org.mx/wscatgeo/v2/geo/mgem/30038) | `92BCA158AB7429F54875C162A20B56FAE86BCA3CE2A160CE0E6AE401454205B1` |
| Xalapa, Veracruz | [30087](https://gaia.inegi.org.mx/wscatgeo/v2/geo/mgem/30087) | `C94B57966C8F372341C72A3D26E343C432CFECC671832E5233CE646D63F69C60` |

~~~powershell
$geo = 'backend/services/geospatial-service'
powershell -NoProfile -ExecutionPolicy Bypass -File "$geo/scripts/Import-Inegi.ps1"
~~~

El script descarga ambos GeoJSON oficiales a una carpeta temporal, registra la fecha, URL y SHA-256, y los monta en solo lectura en un contenedor administrativo. Conserva esos archivos si necesitas repetir exactamente una edición. Si tienes archivos oficiales guardados, impórtalos directamente:

~~~powershell
$data = (Resolve-Path -LiteralPath 'C:\datos\inegi').ProviderPath
$mount = '{0}:/import:ro' -f $data
docker compose run --rm --no-deps --volume $mount geospatial-service import /import/30038.geojson /import/30087.geojson
~~~

Los archivos deben contener `cvegeo`, `cve_ent`, `cve_mun` y `nomgeo` como cadenas. Se aceptan esos nombres en mayúsculas en exportaciones SIG. El importador reconoce GeoJSON RFC 7946 en longitud y latitud WGS 84. Los dos `MultiPolygon` del servicio oficial declaran EPSG:6365 (Mexico ITRF2008 geográfico) dentro de `geometry.crs`. El importador reconoce esa declaración y usa `ST_Transform` de PostGIS para obtener EPSG:4326. Si se parte de un shapefile oficial proyectado, conviértelo primero con [GDAL ogr2ogr](https://gdal.org/en/stable/programs/ogr2ogr.html), respetando el CRS del archivo fuente:

~~~powershell
ogr2ogr -f GeoJSON -t_srs EPSG:4326 -lco RFC7946=YES -where "CVEGEO IN ('30038','30087')" municipios.geojson .\30mun.shp
~~~

La importación acepta `Feature` o `FeatureCollection`, convierte `Polygon` a `MultiPolygon`, valida coordenadas 2D y topología y rechaza claves inconsistentes o repetidas en el mismo lote. El lote se persiste en una transacción. Al actualizar un municipio, conserva el UUID, la fecha de alta y el estado activo. Importar nuevamente los mismos datos deja el registro intacto.

~~~powershell
# Ejemplo administrativo de desactivación y reactivación
docker compose exec -T geospatial-service dotnet UrbanGo.Geospatial.Api.dll set-active 30038 false
docker compose exec -T geospatial-service dotnet UrbanGo.Geospatial.Api.dll set-active 30038 true
~~~

Un municipio inactivo desaparece del listado predeterminado. Su detalle y límite siguen consultables por UUID.

## Consultar por el Gateway

~~~powershell
$geoApi = 'http://localhost:8080/api/geo'
Invoke-RestMethod "$geoApi/health"
Invoke-RestMethod "$geoApi/ready"
Invoke-RestMethod "$geoApi/municipalities"
$all = Invoke-RestMethod "$geoApi/municipalities?includeInactive=true"
$xalapa = $all | Where-Object { $_.stateCode -eq '30' -and $_.municipalityCode -eq '087' }
Invoke-RestMethod "$geoApi/municipalities/$($xalapa.id)"
$response = Invoke-WebRequest -UseBasicParsing "$geoApi/municipalities/$($xalapa.id)/boundary"
$content = if ($response.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($response.Content) } else { $response.Content }
$content | ConvertFrom-Json
~~~

El listado y el detalle omiten la geometría. La ruta `/boundary` devuelve un `Feature` con `MultiPolygon`, claves INEGI y `Content-Type: application/geo+json`. La API devuelve 400 para parámetros inválidos y 404 para UUID válidos sin municipio.

## Validación territorial

`POST /api/geo/locations/validate` recibe un objeto JSON con `latitude` y `longitude` obligatorias. Usa números finitos en EPSG:4326. Los intervalos inclusivos son −90 a 90 para latitud y −180 a 180 para longitud. PostGIS construye el punto en orden **longitud, latitud**. El servidor determina el municipio a partir de los polígonos guardados.

~~~powershell
$geoApi = 'http://localhost:8080/api/geo'
$request = @{ latitude = 19.53; longitude = -96.92 } | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "$geoApi/locations/validate" -Method Post -ContentType 'application/json' -Body $request
~~~

El filtro `ST_Covers` contempla el interior y la frontera y puede aprovechar el índice GiST. La consulta ordena las coincidencias por `ST_Contains` para priorizar el interior y devuelve hasta dos filas con metadatos. Los polígonos se evalúan en PostGIS.

| Coincidencia | HTTP | Resultado |
| --- | --- | --- |
| Interior inequívoco de un municipio activo | 200 | `valid: true`, `reason: "inside"`, municipio asignado. |
| Frontera de un solo municipio activo, sin coincidencias interiores | 200 | `valid: true`, `reason: "boundary"`, municipio asignado. |
| Municipio inequívoco inactivo | 200 | `valid: false`, `reason: "inactive_municipality"`, `municipality: null`. Una frontera inactiva añade `onBoundary: true`. |
| Sin coincidencias | 200 | `valid: false`, `reason: "outside_coverage"`, `municipality: null`. |
| Dos interiores o dos fronteras sin interior | 409 | Problem Details con `reason: "ambiguous_territory"` y `matchType: "interior"` o `"boundary"`. El estado de actividad se evalúa después de resolver la asignación territorial. |
| Solicitud inválida | 400 | Problem Details con `errors` para el cuerpo o las coordenadas. |
| Almacenamiento no disponible | 503 | Problem Details con un mensaje de disponibilidad. |
| Error interno imprevisto | 500 | Problem Details sin detalles de la conexión. |

Una respuesta aceptada contiene `valid`, `reason` y `municipality`. El municipio asignado contiene el UUID real de la base en `id`, su `name`, el código de entidad de dos dígitos en `stateCode` y el **CVEGEO de cinco dígitos** en `municipalityCode`. Los endpoints de la Fase 1 conservan sus códigos municipales de tres dígitos.

Respuesta para la solicitud anterior en el entorno local. Cada instalación devuelve su propio UUID:

~~~json
{
  "valid": true,
  "reason": "inside",
  "municipality": {
    "id": "758e8050-dd8a-4d87-b831-8a690b2cbe8c",
    "name": "Xalapa",
    "stateCode": "30",
    "municipalityCode": "30087"
  }
}
~~~

Ejemplos de respuestas sin asignación:

~~~json
{"valid":false,"reason":"outside_coverage","municipality":null}
~~~

~~~json
{"title":"No se puede determinar un municipio inequívoco.","status":409,"reason":"ambiguous_territory","matchType":"boundary"}
~~~

### Consumo futuro desde Incident Service

Antes de persistir el reporte, Incident enviará las coordenadas a este endpoint. Desde el Gateway usará `/api/geo/locations/validate`. En la red interna de Compose puede usar `http://geospatial-service:8080/locations/validate`. Persistirá el UUID del municipio de la respuesta solo cuando reciba HTTP 200 y `valid: true`. Para HTTP 200 con `valid: false` o HTTP 409 presentará el motivo y pedirá revisar la ubicación. Los errores 503 o timeouts se tratarán como indisponibilidad temporal. La llamada debe usar límite de tiempo y propagar la cancelación del reporte.

## Pruebas de integración y PostgreSQL

Después de aplicar la migración e importar los archivos:

~~~powershell
$geo = 'backend/services/geospatial-service'
powershell -NoProfile -ExecutionPolicy Bypass -File "$geo/tests/Verify-Api.ps1"
Get-Content -Raw "$geo/tests/Verify-Database.sql" |
    docker compose exec -T postgres sh -c 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d geospatial_db'
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\smoke.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File "$geo/tests/Verify-LocationValidation.ps1"
~~~

Para comprobar la idempotencia con los mismos archivos, indica la carpeta temporal que imprimió el importador:

~~~powershell
$data = 'C:\ruta\a\los\archivos\descargados'
powershell -NoProfile -ExecutionPolicy Bypass -File "$geo/tests/Verify-Import.ps1" -DataDirectory $data
~~~

La segunda importación debe dejar ambos registros en `Sin cambios` y conservar UUID, actividad y fechas. La prueba territorial deriva los interiores y los vértices de frontera de los polígonos importados. Ejecútala sobre el entorno local con ambos municipios activos. El script comprueba la inactividad de Coatepec, restaura su estado y utiliza un contenedor aislado para simular un fallo de conexión.

Las áreas del Marco Geoestadístico son unidades de referencia estadística. La integración con Incident, el análisis DBSCAN, los duplicados y las notificaciones corresponden a fases posteriores.
