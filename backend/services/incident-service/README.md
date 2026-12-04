# Incident Service

Incident conserva reportes ciudadanos e incidentes municipales en PostgreSQL. La Fase 2 habilita su alta y lectura privada, además de las rutas existentes de salud, información y sugerencias de categorías.

## Arquitectura

| Capa | Responsabilidad |
| --- | --- |
| Domain | Agregado `Incident`, entidades `Report` e `IncidentStatusHistory`, catálogo de categorías y validaciones básicas. |
| Application | Registro y consulta de reportes, contratos de persistencia y territorio, y sugerencias. |
| Infrastructure | `IncidentDbContext`, configuraciones EF Core, repositorios y migraciones con Npgsql. |
| Api | Endpoints, clientes HTTP tipados de Identity y Geospatial, inyección de dependencias y comando `migrate`. |

## Modelo de PostgreSQL

| Tabla | Campos principales | Integridad e índices |
| --- | --- | --- |
| `incidents` | UUID, municipio, categoría, coordenadas WGS 84, estado, fechas UTC y revisión `bigint`. | Clave primaria UUID. Restricciones de catálogo, estado, rangos, revisión positiva y fechas. Índices por municipio, estado, categoría y fecha. |
| `reports` | UUID, folio, ciudadano, incidente, título, descripción y fecha UTC. | Folio único. FK a `incidents`. Índices por ciudadano y fecha, e incidente y fecha. |
| `incident_status_history` | UUID, incidente, estado anterior y nuevo, actor opcional, fecha UTC y observación opcional. | FK a `incidents`. Restricción de estados válidos y distintos. Índices por incidente y fecha, y actor y fecha. |

Un incidente puede reunir varios reportes. Cada reporte conserva sus UUID, autor, folio y texto original. Las FK locales restringen el borrado de un incidente con reportes o historial. Los UUID de ciudadanos, actores y municipios son referencias externas que no duplican datos personales de Identity. Las fotografías se almacenarán en MinIO en una fase posterior.

Los estados se almacenan con los nombres `Pending`, `InReview`, `Assigned`, `InProgress`, `Resolved`, `Rejected` y `Cancelled`. Un incidente nuevo inicia en `Pending` con revisión 1. Al asociar un reporte, la revisión sube en una unidad y la fecha de actualización conserva la más reciente. EF Core usa la revisión como token de concurrencia para impedir que se pierdan actualizaciones. El historial representa cambios, y las transiciones autorizadas se definirán en la fase municipal.

El catálogo incluye `pothole`, `street-lighting`, `water-leak`, `power-outage`, `waste` y `other`. Las sugerencias mantienen su conjunto de términos y su comportamiento. Las coordenadas aceptan latitudes de −90 a 90 y longitudes de −180 a 180. El dominio normaliza las fechas a UTC.

## API de reportes ciudadanos

El Gateway expone `/api/incidents`. Todas las rutas de reportes requieren `Authorization: Bearer <token>`. Incident consulta `GET /me` de Identity por solicitud. Identity valida la firma, la vigencia del token, la sesión y que la cuenta esté activa y verificada. El UUID devuelto por Identity limita altas y lecturas. El cuerpo de alta solo admite los cinco campos documentados.

| Método y ruta | Resultado |
| --- | --- |
| `POST /api/incidents/reports` | `201 Created` con el reporte y `Location` al detalle. |
| `GET /api/incidents/reports?limit=20&offset=0` | `200 OK` con `items` y `nextOffset`, que vale `null` en la última página. |
| `GET /api/incidents/reports/{id:guid}` | `200 OK` con el reporte propio o `404` si no existe para el ciudadano autenticado. |

El título debe tener hasta 160 caracteres y la descripción hasta 500. Ambos son obligatorios y conservan el texto ingresado. `categoryCode` debe pertenecer al catálogo y las coordenadas WGS 84 deben ser números JSON finitos. La lista ordena por fecha descendente y desempata por UUID en el mismo sentido. Admite `limit` de 1 a 100 y `offset` de 0 a 100 000.

Incident valida la ubicación antes de reservar el folio. Envía las coordenadas a `POST /locations/validate` de Geospatial. Acepta `inside` y una frontera con municipio inequívoco (`boundary`), y persiste el UUID declarado por Geospatial. Una llamada territorial tiene tres segundos de timeout y un reintento con espera breve si la dependencia no está disponible. Identity usa cinco segundos. Las cancelaciones se propagan. En Compose los clientes usan `http://identity-service:8080` y `http://geospatial-service:8080`. Fuera de Compose las direcciones se pueden configurar con `Identity__BaseUrl` y `Geospatial__BaseUrl`.

El folio tiene el formato `RPT-AAAA-NNNNNNNN`. Usa el año UTC y un número de la secuencia global de PostgreSQL, con relleno mínimo de ocho dígitos. La secuencia no se reinicia cada año. La concurrencia no duplica folios. Una operación fallida puede consumir un número. EF Core inserta el incidente y el reporte en una sola transacción. El incidente arranca en `Pending`, queda en revisión 2 tras asociar el reporte inicial y todavía no tiene cambios de estado que registrar.

### Ejemplo en PowerShell

Proporciona en `$accessToken` un token vigente obtenido de Identity con una cuenta verificada.

```powershell
$base = 'http://localhost:8080'
$headers = @{ Authorization = "Bearer $accessToken" }
$body = @{
    title = 'Bache en la calle'
    description = 'El bache afecta el paso junto a la esquina.'
    categoryCode = 'pothole'
    latitude = 19.53
    longitude = -96.92
} | ConvertTo-Json

$created = Invoke-RestMethod "$base/api/incidents/reports" -Method Post -Headers $headers -ContentType 'application/json' -Body $body
Invoke-RestMethod "$base/api/incidents/reports?limit=20&offset=0" -Headers $headers
Invoke-RestMethod "$base/api/incidents/reports/$($created.id)" -Headers $headers
```

Ejemplo de respuesta de alta o detalle:

```json
{
  "id": "b946780c-7cee-4a0d-ab11-70e347720f09",
  "incidentId": "336e3356-8a8c-4901-b84c-d264f066e6b6",
  "folio": "RPT-2026-00000001",
  "title": "Bache en la calle",
  "description": "El bache afecta el paso junto a la esquina.",
  "categoryCode": "pothole",
  "municipalityId": "758e8050-dd8a-4d87-b831-8a690b2cbe8c",
  "latitude": 19.53,
  "longitude": -96.92,
  "createdAt": "2026-12-03T15:00:00+00:00",
  "status": "Pending"
}
```

Para mostrar el nombre del municipio, consulta el catálogo de Geospatial por `municipalityId`.

### Errores

| HTTP | Motivo |
| --- | --- |
| 400 | JSON, campos, categoría, coordenadas o parámetros de paginación inválidos. |
| 401 | Falta el token o Identity rechaza el token o la sesión. |
| 403 | Identity deniega el acceso o devuelve un perfil sin correo verificado. |
| 404 | Reporte inexistente o de otro ciudadano. |
| 409 | `ambiguous_territory`. Incluye `matchType` cuando Geospatial distingue frontera e interior. |
| 415 | El cuerpo del alta no es JSON. |
| 422 | `outside_coverage` o `inactive_municipality`. |
| 503 | Identity indisponible o `geospatial_unavailable` al validar ubicación. |

La Fase 2 no publica `IncidentCreatedV1`, `IncidentCommunitySnapshotV1` ni `IncidentNotificationRequestedV1`. Los reportes creados quedan disponibles en la bandeja privada. Su proyección al mapa público depende de la publicación de eventos prevista para la Fase 5.

## Ejecución y migraciones

La aplicación lee `ConnectionStrings__Default` de Compose y exige una conexión explícita a `incident_db`. Desde la raíz, con PostgreSQL activo, revisa primero la base de destino:

```powershell
@'
SELECT current_database(), current_schema();
SELECT schemaname, tablename
FROM pg_tables
WHERE schemaname NOT LIKE 'pg_%' AND schemaname <> 'information_schema'
ORDER BY 1, 2;
'@ | docker compose exec -T postgres sh -c 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d incident_db'
```

Si el esquema corresponde al estado esperado, reconstruye Incident y aplica la migración explícitamente. En el arranque HTTP el servicio deja el esquema como está.

```powershell
docker compose config --quiet
docker compose up -d --build --no-deps incident-service
docker compose exec -T incident-service dotnet UrbanGo.Incident.Api.dll migrate
```

EF Core registra `InitialIncidentCore` y `CitizenReportFolios` en `__EFMigrationsHistory`. La segunda migración agrega la secuencia `report_folio_seq` y conserva las filas existentes. Una segunda ejecución aplica solo las migraciones que sigan pendientes.

## Pruebas

```powershell
dotnet build backend/UrbanGo.slnx
dotnet test backend/services/incident-service/tests/UrbanGo.Incident.Tests --no-build
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/smoke.ps1
```

Las pruebas de PostgreSQL requieren `INCIDENT_TEST_CONNECTION` y una base local con las migraciones aplicadas. Con el puerto de PostgreSQL de Compose accesible desde el host, usa la conexión del contenedor sin imprimirla:

```powershell
$env:INCIDENT_TEST_CONNECTION = (docker compose exec -T incident-service printenv ConnectionStrings__Default) -replace '^Host=postgres(?=;)', 'Host=127.0.0.1'
try {
    dotnet test backend/services/incident-service/tests/UrbanGo.Incident.Tests --no-build
}
finally {
    $env:INCIDENT_TEST_CONNECTION = $null
}
```

Cada prueba de persistencia usa una transacción que se revierte al terminar. Se comprueban la migración, la recuperación del agregado y sus UUID, folios únicos, FK, estados y concurrencia. Si falta la variable, xUnit omite las pruebas de PostgreSQL.

Para verificar Identity, el Gateway, PostgreSQL y Geospatial en Compose, ejecuta `node backend/services/incident-service/tests/Verify-CitizenReports.mjs` desde la raíz. Requiere Xalapa y Coatepec activos e importados. Usa ubicaciones de prueba de solo lectura, cuentas exclusivas de la ejecución y elimina únicamente sus propios registros. Los casos de municipio inactivo y fallos del cliente territorial también se cubren en xUnit con respuestas controladas. Si existe una instancia local de Incident configurada con Geospatial inaccesible, establece `INCIDENT_TEST_OFFLINE_URL` con su origen directo para comprobar el `503` por HTTP.

## Fases siguientes

| Fase | Trabajo pendiente |
| --- | --- |
| 3 | Evidencia en MinIO y detección de duplicados para vincular reportes. |
| 4 | Gestión municipal, permisos, transiciones y escritura del historial. |
| 5 | Outbox y publicación a RabbitMQ para Geospatial, Community y Notification. |
| 6 | Órdenes de trabajo, evidencia de reparación, cierre y pruebas de flujo completo. |

Las futuras integraciones seguirán los contratos ya definidos por [Geospatial](../geospatial-service/INCIDENT-INTEGRATION.md), [Community](../community-service/COMMUNITY-INTEGRATION.md) y [Notification](../notification-service/NOTIFICATION-INTEGRATION.md).
