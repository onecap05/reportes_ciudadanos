# UrbanGo Geospatial Service · Fases 1 a 6

El servicio almacena áreas geoestadísticas municipales en PostgreSQL 17 con PostGIS y mantiene una proyección espacial de incidentes mediante RabbitMQ. La API pública consulta municipios, valida coordenadas y permite buscar incidentes visibles en el mapa. La API interna sugiere posibles incidentes duplicados. La importación y la activación de municipios se ejecutan con comandos administrativos del mismo ejecutable.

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

Las áreas del Marco Geoestadístico son unidades de referencia estadística.

## Fase 3 · Proyección espacial de incidentes

| Capa | Archivos y responsabilidades |
| --- | --- |
| Domain | `Incidents/GeoIncident.cs` define estados, datos de creación inmutables y reglas de visibilidad. |
| Application | `Incidents/` define consultas, filtros, proyección y validación de los contratos V1. Reutiliza la validación territorial de la Fase 2. |
| Infrastructure | `Persistence/GeoIncidentConfiguration.cs`, `SpatialIncidentRepository.cs` e `IncidentProjectionStore.cs` implementan el modelo, las consultas y la transacción del inbox. `Messaging/` contiene el consumidor, la topología y el publicador administrativo de prueba. |
| Api | `SpatialIncidentEndpoints.cs` valida parámetros y devuelve JSON o GeoJSON. El mismo ejecutable ofrece el comando local `publish-test-events`. |

Se agregaron RabbitMQ.Client 7.2.2 y Microsoft.Extensions.Hosting.Abstractions 10.0.15. La migración aditiva `20261201230042_IncidentSpatialProjection` se aplica con el mismo comando `migrate` y conserva los municipios. Crea `geo_incidents` con PK `IncidentId`, FK a `municipalities`, ubicación `geometry(Point,4326)` y columna generada `geography(Point,4326)`. Ambas columnas espaciales tienen GiST. Los filtros tienen índices por municipio, categoría y estado. `geo_incident_inbox` guarda metadatos de eventos por `EventId` y permite recuperar cambios de estado que llegaron antes de la creación. `/api/geo/ready` verifica también las tablas nuevas.

### Consultar incidentes por el Gateway

| Ruta | Parámetros obligatorios | Orden |
| --- | --- | --- |
| `GET /api/geo/incidents/nearby` | `latitude`, `longitude`, `radiusMeters` entre 1 y 50 000 | Distancia geodésica en metros y UUID para desempatar. |
| `GET /api/geo/incidents/in-bounds` | `south`, `west`, `north`, `east` | UUID ascendente. Envía `nextCursor` como `after` en la página siguiente. |

Ambas rutas admiten `municipalityId`, `categoryCode`, `status`, `limit` (1 a 100, 50 por defecto) y `format=json|geojson`. La categoría distingue mayúsculas y minúsculas. Conserva el área y los filtros al avanzar con `after`. Las páginas reflejan las filas visibles en cada consulta. El rectángulo incluye sus bordes y admite hasta 5 grados por eje. Para áreas que crucen el antimeridiano, envía dos rectángulos separados en ±180 y combina por UUID. Los valores inválidos devuelven HTTP 400 con Problem Details.

JSON devuelve `items` y `nextCursor`. GeoJSON usa `application/geo+json` y devuelve un `FeatureCollection` con geometrías `Point` en orden longitud, latitud. El cursor se incluye como miembro adicional de la colección. La proximidad incluye `distanceMeters`. El área usa intersección geométrica y la proximidad usa `ST_DWithin` sobre `geography`.

El mapa público muestra `Pending`, `InReview`, `Assigned` e `InProgress` de municipios activos cuando la proyección procede de un evento de creación validado territorialmente y no tiene conflicto de estado. La visibilidad comunitaria de `Pending` no representa aprobación municipal. `Resolved`, `Rejected` y `Cancelled` quedan fuera de las consultas públicas del mapa y de sus filtros; se conservan en Incident para seguimiento e historial. Geospatial entrega únicamente UUID de incidente, categoría, estado y ubicación; Incident sirve los metadatos de reporte mediante su consulta pública con campos personales omitidos y textos que ocultan datos de contacto evidentes. Las fotos y videos originales de MinIO continúan privados; Incident sirve públicamente solo copias de fotografías que el autor autorizó expresamente, recodificadas para retirar metadatos. Los análisis históricos mantienen sus estados actuales, incluidos los resueltos, pero no incorporan `Pending`.

~~~powershell
$geoApi = 'http://localhost:8080/api/geo'
Invoke-RestMethod "$geoApi/incidents/nearby?latitude=19.53&longitude=-96.92&radiusMeters=2000&limit=20"
Invoke-WebRequest -UseBasicParsing "$geoApi/incidents/in-bounds?south=19.2&west=-97.2&north=19.8&east=-96.6&status=Resolved&format=geojson"
~~~

### Contratos y sincronización

El consumidor declara el exchange directo durable `urbango.incidents.v1` y la cola quorum durable `urbango.geospatial.incidents.v1`. Usa las opciones existentes `RabbitMq:Host`, `Username` y `Password`. `RabbitMq:IncidentExchange` y `RabbitMq:GeospatialQueue` admiten valores alternativos. `RabbitMq:ConsumeGeospatial=false` deshabilita el consumidor.

| Contrato en `UrbanGo.Shared.Contracts` | Routing key |
| --- | --- |
| `IncidentCreatedV1` | `incident.created.v1` |
| `IncidentStatusChangedV1` | `incident.status-changed.v1` |
| `IncidentResolvedV1` | `incident.resolved.v1` |

La creación verifica las coordenadas y la coincidencia inequívoca con el municipio registrado. Conserva incidentes históricos de municipios inactivos en la proyección. Una creación posterior requiere los mismos datos de origen. El consumidor serializa las escrituras por incidente y confirma el mensaje después del commit de la proyección y el inbox. Los reenvíos deben conservar el mismo `EventId`.

Un cambio que precede a la creación queda en el inbox. Al crear o actualizar la proyección se usa el estado con mayor `OccurredAt` del mismo municipio y con fecha igual o posterior a la creación. La precisión efectiva es de microsegundos. Un empate con estados distintos oculta la proyección hasta que llegue un estado posterior inequívoco. V1 depende de timestamps y relojes del emisor. El orden de entrega y `PreviousStatus` no permiten reconstruir con certeza todas las transiciones. Para una integración más robusta, el futuro productor puede usar una revisión monotónica por incidente, un evento versionado con visibilidad pública explícita y un outbox transaccional en Incident.

El trabajador se reconecta a RabbitMQ y espera la disponibilidad de la base y el esquema antes de consumir. Para fallos de procesamiento admite cuatro intentos por entrega, con hasta cinco segundos por intento y esperas de uno, dos y cuatro segundos. Descarta mensajes inválidos y envía los agotados a `urbango.geospatial.incidents.v1.dead`. La cola tiene un límite de redeliveries y dead lettering de al menos una vez. Cuando se corrija la causa, un operador puede volver a publicar desde la cola de descarte preservando el ID y la clave original. No hay replay automático ni limpieza automática del inbox.

Incident aún debe producir los tres eventos. Publicará JSON versionado con mensajes persistentes, confirmaciones del broker y enrutamiento obligatorio. Asegura la existencia de la topología antes de publicar. Geospatial se sincroniza exclusivamente mediante eventos y usa solo `geospatial_db`.

### Verificación reproducible

Con PostgreSQL, RabbitMQ, Gateway y Geospatial en ejecución y ambos municipios activos:

~~~powershell
$geo = 'backend/services/geospatial-service'
powershell -NoProfile -ExecutionPolicy Bypass -File "$geo/tests/Verify-IncidentSpatialProjection.ps1"
~~~

La prueba levanta un consumidor con su propio exchange y sus colas `urbango.geospatial.test.*`, publica mensajes persistentes desde el comando local `publish-test-events` y valida consultas a través del Gateway. Deriva coordenadas con PostGIS de los límites existentes. Simula un bloqueo temporal de PostgreSQL para un solo incidente y desconecta únicamente su conexión RabbitMQ de pruebas. Al terminar borra los mensajes, la topología y las filas temporales que creó. Ejecuta la prueba en el entorno local porque sus filas pueden aparecer temporalmente en el mapa. El comando de publicación solo acepta nombres de prueba y carece de endpoint HTTP.

## Fase 4 · Posibles incidentes duplicados

Geospatial sugiere incidentes relacionados con las coordenadas y la categoría de un reporte. Incident Service decidirá si registra el testimonio y sus evidencias en un incidente existente. La consulta de Geospatial es de solo lectura y reutiliza la proyección y los índices de la Fase 3. No requiere migración.

### Contrato interno

Envía `POST http://geospatial-service:8080/internal/duplicates/candidates` desde la red interna con `Content-Type: application/json` y el encabezado `X-UrbanGo-Geospatial-Token`. El Gateway responde HTTP 404 en `/api/geo/internal/*` y quita ese encabezado al reenviar cualquier otra petición pública a Geospatial. El servicio exige la credencial antes de leer el cuerpo y compara huellas SHA-256 de longitud fija en tiempo constante. La respuesta autenticada lleva `Cache-Control: no-store`.

Configura `GEOSPATIAL_INTERNAL_TOKEN` en el entorno de Compose. El contenedor lo recibe como `Geospatial__InternalToken`. Usa un secreto aleatorio de 32 bytes o más de entropía. El formato admite de 32 a 128 caracteres alfanuméricos ASCII, guion y guion bajo. Sin un secreto configurado, la ruta rechaza todas las consultas. Para desplegar fuera de la red local de desarrollo, usa transporte cifrado y un mecanismo gestionado de identidad entre servicios o de entrega de secretos. Incident deberá obtener su credencial del entorno seguro y llamar directamente a Geospatial con un tiempo límite y cancelación.

| Campo | Validación |
| --- | --- |
| `latitude`, `longitude` | Números finitos en `[-90,90]` y `[-180,180]`. |
| `municipalityId` | UUID no vacío. Debe coincidir con el municipio asignado por la validación territorial. |
| `categoryCode` | Código exacto de Incident, sensible a mayúsculas, con hasta 64 caracteres. |
| `referenceTime` | Fecha ISO 8601 con zona explícita y a partir de 1970 UTC. Delimita la antigüedad con `CreatedAt`. El estado corresponde a la proyección actual. |
| `excludeIncidentId` | UUID no vacío, opcional o `null`. |
| `limit` | Entero opcional de 1 a 25, con 10 por defecto. |

HTTP 200 devuelve `{ "candidates": [...] }`. Cada candidato contiene `incidentId`, `distanceMeters`, `categoryCode`, `status`, `score`, `confidence` y `reasons`. Un resultado elegible sin coincidencias devuelve `{ "candidates": [] }`.

| HTTP | Significado |
| --- | --- |
| 400 | Cuerpo o parámetros inválidos. |
| 401 | Credencial ausente o inválida. |
| 409 | `municipality_mismatch` o `ambiguous_territory`. |
| 413 | Cuerpo superior a 4 KiB. |
| 422 | `outside_coverage` o `inactive_municipality`. |
| 503 | Almacenamiento geoespacial no disponible. |

### Elegibilidad, reglas y puntuación

Se utiliza la política territorial de la Fase 2. Se admite un punto sobre la frontera cuando hay un único municipio elegible. La búsqueda exige el municipio activo y el mismo código de categoría. Incluye `Pending`, `InReview`, `Assigned` e `InProgress`. Excluye `Resolved`, `Rejected`, `Cancelled` y las proyecciones con conflicto de estado. La exclusión de todos los resueltos evita sugerir una reparación anterior como un problema activo. El mapa público conserva sus reglas de visibilidad de la Fase 3.

| Categoría | Radio en metros | Ventana desde la creación en días | Puntuación mínima |
| --- | ---: | ---: | ---: |
| `pothole` | 35 | 30 | 65 |
| `street-lighting` | 25 | 14 | 70 |
| `water-leak` | 60 | 7 | 60 |
| `waste` | 45 | 10 | 65 |
| `power-outage` | 350 | 2 | 55 |
| Cualquier otro código válido | 25 | 7 | 70 |

Son heurísticas provisionales sin validación empírica. Las reglas están en `UrbanGo.Geospatial.Api/appsettings.json`. En el contenedor se pueden sobreescribir con claves de configuración como `DuplicateDetection__Categories__pothole__RadiusMeters` o `DuplicateDetection__Default__WindowDays`. Se aceptan radios de 1 a 3 000 metros, ventanas de 1 a 180 días y mínimos de 0 a 100. Los cambios se cargan al reiniciar el servicio.

La puntuación de cada candidato elegible tiene 45 puntos por categoría exacta, hasta 35 por proximidad y hasta 20 por recencia. El estado determina la elegibilidad. Con distancia y radio expresados en metros, y antigüedad y ventana en horas:

~~~text
score = floor(45 + 35 × (1 − distancia/radio) + 20 × (1 − antigüedad/ventana) + 0.5)
~~~

`high` corresponde a 85–100, `medium` a 70–84 y `low` a 0–69. La etiqueta expresa la fuerza de la coincidencia según la regla, sin valor de probabilidad estadística. Las razones incluyen `same_category`, `nearby_location` y `active_status`. Se añade `recent_incident` durante el primer cuarto de la ventana. Se ordena por puntuación descendente, menor distancia, menor antigüedad y UUID ascendente.

El repositorio ejecuta la selección con `ST_DWithin` sobre `LocationGeography`, que usa un GiST existente. PostGIS calcula la distancia geodésica con `ST_Distance`. PostgreSQL aplica el umbral, el orden y el límite antes de devolver candidatos. La ventana usa `CreatedAt` e incluye sus extremos. Cada consulta utiliza los estados sincronizados que están disponibles en el momento de ejecutarla. Una lista vacía puede reflejar el retraso de RabbitMQ. Incident debe permitir la revisión posterior o el reintento ante retraso e indisponibilidad. [PostGIS ST_DWithin](https://postgis.net/docs/ST_DWithin.html)

### PowerShell

Con el stack local en ejecución, estas pruebas generan sus propias credenciales y proyecciones temporales, llaman a la API desde la red interna de Compose y comprueban los datos después de la limpieza. Ejecuta las dos pruebas en secuencia con Xalapa y Coatepec activos.

~~~powershell
dotnet build backend/UrbanGo.slnx
docker compose config --quiet
docker compose up -d --build --no-deps geospatial-service api-gateway
$geo = 'backend/services/geospatial-service'
powershell -NoProfile -ExecutionPolicy Bypass -File "$geo/tests/Verify-DuplicateDetection.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -File "$geo/tests/Verify-IncidentSpatialProjection.ps1"
~~~

Para activar el endpoint durante una sesión local de desarrollo, si todavía no tienes una credencial configurada:

~~~powershell
$bytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$env:GEOSPATIAL_INTERNAL_TOKEN = [BitConverter]::ToString($bytes).Replace('-', '')
docker compose up -d --no-deps geospatial-service
~~~

El modelo y la fórmula viven en `Domain/Incidents/DuplicatePolicy.cs`, el caso de uso en `Application/Incidents/DuplicateSearch.cs`, la consulta en `Infrastructure/Persistence/DuplicateCandidateRepository.cs` y el contrato HTTP y la credencial en `Api/DuplicateEndpoint.cs` e `InternalServiceCredential.cs`.

## Fase 5 · DBSCAN y zonas críticas

DBSCAN busca concentraciones en la proyección pública de incidentes. `epsMeters` define la distancia máxima entre vecinos y `minPoints` el número mínimo de incidentes, incluido el propio punto, para ser un punto núcleo. Los núcleos conectados y sus puntos de borde forman grupos. Los puntos que no alcanzan un núcleo quedan como ruido. Una cadena puede formar un solo grupo aunque sus extremos estén a más de `epsMeters`. El agrupamiento visual de marcadores depende del zoom y sirve para dibujar el mapa. DBSCAN trabaja en metros y sus resultados dependen de los puntos, el período y los parámetros seleccionados. [Manual de ST_ClusterDBSCAN](https://postgis.net/docs/ST_ClusterDBSCAN.html)

Cada solicitud analiza un municipio activo. PostGIS obtiene un punto dentro de su límite del INEGI con `ST_PointOnSurface` y elige la zona UTM WGS 84 norte a partir de su longitud. Xalapa y Coatepec usan **EPSG:32614**. Otros municipios de México usan la zona correspondiente a su punto de referencia. Un municipio que cruce una línea entre zonas conserva una única zona para toda la consulta. Cerca de esa línea existe una diferencia entre distancias planas y geodésicas. Se transforma cada punto antes de aplicar `ST_ClusterDBSCAN` con orden por UUID, incluidos los casos de asignación ambigua de un punto de borde. El identificador numérico del grupo corresponde a esa selección y puede cambiar con los parámetros o al cambiar la proyección de incidentes. [Documentación de ST_Transform](https://postgis.net/docs/ST_Transform.html)

### Endpoints públicos

- `GET /api/geo/clusters` devuelve grupos y UUID de incidentes aislados. Los grupos se ordenan por identificador de la consulta.
- `GET /api/geo/hotspots` interpreta esos grupos según los umbrales siguientes y devuelve las zonas priorizadas.

| Parámetro | Validación y valor inicial |
| --- | --- |
| `municipalityId` | UUID de un municipio activo. Obligatorio. |
| `categoryCode` | Código exacto opcional. Sin filtro se analizan todas las categorías juntas. |
| `status` | Estado opcional. El universo público siempre se limita a `Pending`, `InReview`, `Assigned` e `InProgress`, sin conflictos de estado. Pedir explícitamente un estado cerrado devuelve cero incidentes. |
| `from`, `to` | Fechas ISO 8601 con zona explícita. `to` toma la hora UTC actual por defecto y `from` queda 30 días antes de `to`. Ventana ascendente de hasta 90 días, desde 1970 UTC. Usa `CreatedAt` con `from` inclusivo y `to` exclusivo. |
| `epsMeters` | Número finito de 5 a 1 000 metros. Predeterminado 150. |
| `minPoints` | Entero de 2 a 30. Predeterminado 3. |
| `limit` | Solo hotspots. Entero de 1 a 100, predeterminado 20. Limita la salida después de clasificar todas las zonas. |
| `format` | `json` por defecto o `geojson`. |

HTTP 400 indica parámetros inválidos. Un municipio desconocido o inactivo devuelve 404. Si más de 3 000 incidentes cumplen los filtros se devuelve 422 con `reason: analysis_input_limit` y `maximumIncidents: 3000`. Reduce el período o aplica un filtro para analizar el conjunto completo. PostgreSQL no disponible o una consulta que exceda el tiempo de espera devuelve 503.

### Métricas y representación

Ambos formatos devuelven `parameters` y `metrics` en la raíz. Las métricas incluyen incidentes analizados, grupos, incidentes agrupados y ruido. Hotspots añade `hotspotCount` y `returnedHotspotCount`. Cada grupo incluye centro, municipio, conteos por categoría y estado, y antigüedad mínima, media y máxima en días respecto a `to`. El centro es el centroide de los puntos. La huella aproxima su extensión mediante la envolvente convexa con un búfer fijo de 25 metros que también da área a cadenas y puntos coincidentes. Puede cruzar el límite municipal y corresponde únicamente a una representación analítica. [Documentación de ST_Buffer](https://postgis.net/docs/ST_Buffer.html)

JSON devuelve la colección `clusters` o `hotspots`, con `properties` y `footprint` por elemento. Con `format=geojson` se obtiene `application/geo+json` y una `FeatureCollection` con polígonos en WGS 84, longitud seguida de latitud. Los parámetros y las métricas se conservan como miembros adicionales. Clusters añade `isolatedIncidentIds` a ambos formatos. Una consulta sin datos devuelve una colección vacía y conteos en cero. Una consulta que solo encuentra ruido conserva el conteo de incidentes aislados.

Incident obtiene la pertenencia exacta a cada grupo mediante una ruta interna protegida que reutiliza DBSCAN y la clasificación de hotspots. El análisis operativo incluye los estados abiertos y devuelve UUID para relacionar la concentración con la bandeja municipal. [Contrato interno de concentración](INCIDENT-INTEGRATION.md#concentración-para-la-priorización-municipal)

### Zonas críticas

La intensidad es el número de incidentes por kilómetro cuadrado de huella. Se usa el nivel más alto que cumpla ambos umbrales. Son heurísticas operativas y no representan gravedad ni una evaluación estadística de riesgo.

| Nivel | Incidentes mínimos | Incidentes por km² mínimos |
| --- | ---: | ---: |
| `high` | 12 | 40 |
| `medium` | 6 | 20 |
| `low` | 4 | 10 |

La categoría predominante es la más frecuente, con desempate por código ordinal. Las zonas se ordenan por nivel descendente, cantidad de incidentes descendente, densidad descendente e identificador ascendente. Una agrupación debajo de los umbrales sigue disponible en clusters.

### Persistencia, rendimiento e integración

`ClusterPolicy.cs` contiene reglas e intensidad. `ClusterAnalysis.cs` define la consulta, sus contratos y la clasificación. `ClusterAnalysis.sql` y `ClusterAnalysisRepository.cs` ejecutan la consulta parametrizada en una sola lectura de PostgreSQL. `ClusterEndpoints.cs` valida los parámetros y publica los resultados. La migración `20261202095024_IncidentClusteringIndex` crea concurrentemente el índice B-tree `(MunicipalityId, CreatedAt)` sobre la proyección. El índice limita por ámbito territorial y período. La consulta no aplica una ventana geométrica adicional ni requiere calcular la pertenencia municipal por punto. El municipio ya se validó al proyectar el evento.

El filtro obtiene hasta 3 001 filas para detectar exceso antes de transformar o agrupar. Dos consultas de prueba con 2 400 puntos, una dispersa y otra densa, comprueban la ejecución cerca del límite. `EXPLAIN ANALYZE` usa el SQL real de la aplicación para mostrar el plan y permite verificar el índice municipal y temporal. El comando de análisis tiene un tiempo de espera de 10 segundos. El costo depende de la distribución, la concurrencia y los recursos de PostgreSQL.

Cada solicitud usa la proyección de RabbitMQ disponible en ese momento. El análisis no guarda agrupaciones ni inicia otro consumidor. Puede haber un retraso entre el cambio en Incident y su aparición en las consultas. Queda pendiente el productor de eventos de Incident y la visualización en MapLibre. Ambos endpoints usan la política pública de Fase 3.

### Verificación en PowerShell

~~~powershell
dotnet build backend/UrbanGo.slnx
docker compose config --quiet
docker compose up -d --build --no-deps geospatial-service
docker compose exec -T geospatial-service dotnet UrbanGo.Geospatial.Api.dll migrate

$geo = 'backend/services/geospatial-service'
powershell -NoProfile -ExecutionPolicy Bypass -File "$geo/tests/Verify-ClusterAnalysis.ps1"
$base = 'http://localhost:8080/api/geo'
$municipalities = Invoke-RestMethod "$base/municipalities"
$xalapa = ($municipalities | Where-Object name -eq 'Xalapa').id
Invoke-RestMethod "$base/clusters?municipalityId=$xalapa"
Invoke-WebRequest -UseBasicParsing "$base/hotspots?municipalityId=$xalapa&limit=10&format=geojson"
~~~

La prueba usa posiciones derivadas de los límites importados, una cadena de cuatro puntos separados por 120 metros, grupos de varios tamaños, ruido y una rejilla para el plan de ejecución. Crea y retira sus propios registros y comprueba una huella de los datos originales. Ejecútala en el stack local con Xalapa y Coatepec activos, en secuencia con las pruebas anteriores.

La prueba acepta `-Gateway` para usar otro puerto de YARP. `-OfflineBase` permite apuntar a una instancia de Geospatial ya iniciada con una conexión de PostgreSQL indisponible. Por defecto el script crea esa instancia aislada en Docker.

## Fase 6 · Verificación final

Geospatial conserva municipios y geometrías del INEGI, valida coordenadas en PostGIS, mantiene una proyección mediante RabbitMQ y expone consultas de incidentes, duplicados internos, DBSCAN y hotspots. Los mapas de UrbanGo consumen las consultas públicas. Incident publica la proyección mediante su outbox. Consulta el [contrato de integración](INCIDENT-INTEGRATION.md).

La revisión cubrió validación territorial, visibilidad pública, configuración de YARP, credencial interna, límites de consulta, errores y procesamiento del inbox. La deduplicación de eventos de creación compara los datos inmutables de la proyección antes de confirmar un reenvío. Si se reutiliza el ID con otra categoría o ubicación, el mensaje llega a la cola de descarte. La corrección reutiliza el esquema existente.

Para la prueba integral configura `GEOSPATIAL_INTERNAL_TOKEN` en el `.env` local ignorado por Git o mediante el entorno de Compose. Si el servicio ya está en ejecución, vuelve a levantarlo para que tome la configuración. No copies el valor en el código, en argumentos de navegador ni en ejemplos.

~~~powershell
dotnet build backend/UrbanGo.slnx
docker compose config --quiet
docker compose up -d --build --no-deps geospatial-service
docker compose exec -T geospatial-service dotnet UrbanGo.Geospatial.Api.dll migrate

$geo = 'backend/services/geospatial-service'
Get-Content -Raw "$geo/tests/Verify-Database.sql" |
    docker compose exec -T postgres sh -c 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d geospatial_db'
if ($LASTEXITCODE) { throw 'Falló la comprobación de PostgreSQL.' }
$tests = 'Verify-Api.ps1', 'Verify-LocationValidation.ps1',
    'Verify-IncidentSpatialProjection.ps1', 'Verify-DuplicateDetection.ps1',
    'Verify-ClusterAnalysis.ps1', 'Verify-GeospatialIntegration.ps1'
foreach ($test in $tests) {
    powershell -NoProfile -ExecutionPolicy Bypass -File "$geo/tests/$test"
    if ($LASTEXITCODE) { throw "Falló $test" }
}
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/smoke.ps1
docker compose ps
~~~

Ejecuta las pruebas en secuencia en Compose local. La integración completa crea cuatro incidentes sintéticos por RabbitMQ en un exchange aislado. Comprueba que `Pending` aparezca solo en el mapa, no en los análisis agregados, el acceso interno a duplicados, GeoJSON, la clasificación como hotspot, las transiciones, el reenvío y un reinicio de Geospatial. La prueba limpia únicamente sus UUID y la topología aislada. También compara la huella de los municipios y verifica que la credencial no aparezca en las respuestas verificadas ni en los logs examinados.
