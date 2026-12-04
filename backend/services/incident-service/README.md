# Incident Service

Incident conserva reportes ciudadanos e incidentes municipales en PostgreSQL. Permite registrar y consultar reportes propios, adjuntar fotografías privadas en MinIO, vincular posibles duplicados y gestionar la revisión municipal, la asignación y la reparación.

## Arquitectura

| Capa | Responsabilidad |
| --- | --- |
| Domain | Agregados `Incident` y `WorkOrder`, entidades de reportes, evidencias e historiales, reglas de transición y catálogo de categorías. |
| Application | Registro, consulta y vinculación de reportes, gestión municipal y operativa, y contratos de autorización de evidencias, persistencia y territorio. |
| Infrastructure | `IncidentDbContext`, configuraciones EF Core, repositorios, migraciones con Npgsql y almacenamiento compatible con S3. |
| Api | Endpoints, clientes HTTP tipados de Identity y Geospatial, validación de imágenes, limpieza de reservas y comando `migrate`. |

## Modelo de PostgreSQL

| Tabla | Campos principales | Integridad e índices |
| --- | --- | --- |
| `incidents` | UUID, municipio, categoría, coordenadas WGS 84, estado, fechas UTC y revisión `bigint`. | Clave primaria UUID. Restricciones de catálogo, estado, rangos, revisión positiva y fechas. Índices por municipio, estado, categoría y fecha. |
| `reports` | UUID, folio, ciudadano, incidente, título, descripción y fecha UTC. | Folio único. FK a `incidents`. Índices por ciudadano y fecha, e incidente y fecha. |
| `report_evidence` | UUID, reporte, clave de objeto, nombre saneado, MIME, tamaño, huella, fechas UTC y disponibilidad. | FK restringida a `reports`. Clave de objeto única y huella única por reporte. Índice de reservas pendientes. |
| `incident_status_history` | UUID, incidente, estado anterior y nuevo, actor opcional, fecha UTC y observación opcional. | FK a `incidents`. Restricción de estados válidos y distintos. Índices por incidente y fecha, y actor y fecha. |
| `work_orders` | UUID, incidente, municipio, trabajador asignado, asignador, fechas UTC, estado operativo, avance y revisión. | Una orden por incidente en esta fase. La FK compuesta exige que el municipio de la orden coincida con el del incidente. |
| `work_order_activity` | UUID, orden, revisión, acción, actor, fecha UTC, avance y observación. | FK restringida a `work_orders` y revisión única por orden. |

Un incidente puede reunir varios reportes. Cada reporte conserva sus UUID, autor, folio y texto original. Las FK locales restringen el borrado de un incidente con reportes o historial. Los UUID de ciudadanos, actores y municipios son referencias externas que no duplican datos personales de Identity. PostgreSQL conserva los metadatos de las fotos y MinIO almacena su contenido.

Los estados se almacenan con los nombres `Pending`, `InReview`, `Assigned`, `InProgress`, `Resolved`, `Rejected` y `Cancelled`. Un incidente nuevo inicia en `Pending` con revisión 1. Al asociar un reporte o cambiar el estado, la revisión aumenta y la fecha de actualización conserva la más reciente. Cada cambio registra su revisión en el historial. EF Core usa las revisiones del incidente y de la orden como tokens de concurrencia.

El catálogo incluye `pothole`, `street-lighting`, `water-leak`, `power-outage`, `waste` y `other`. Las sugerencias mantienen su conjunto de términos y su comportamiento. Las coordenadas aceptan latitudes de −90 a 90 y longitudes de −180 a 180. El dominio normaliza las fechas a UTC.

## API de reportes ciudadanos

El Gateway expone `/api/incidents`. Todas las rutas de reportes requieren `Authorization: Bearer <token>`. Incident consulta `GET /me` de Identity por solicitud. Identity valida la firma, la vigencia del token, la sesión y que la cuenta esté activa y verificada. El UUID devuelto por Identity limita altas y lecturas. El alta admite los cinco campos originales y `existingIncidentId` opcional.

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

## Evidencias y vinculación de reportes

Todas las rutas nuevas requieren una sesión verificada de Identity. La API devuelve 404 si el reporte o la evidencia están fuera del alcance del ciudadano.

| Método y ruta | Resultado |
| --- | --- |
| `POST /api/incidents/reports/{id}/evidence` | Recibe una fotografía en el campo `file` de un formulario multipart. Devuelve 201 con `Location` o 200 con la evidencia existente si se repite el contenido. |
| `GET /api/incidents/reports/{id}/evidence` | Devuelve `{ "items": [] }` con metadatos `id`, `reportId`, `originalName`, `mimeType`, `size` y `createdAt`. |
| `GET /api/incidents/reports/{id}/evidence/{evidenceId}` | Descarga privada con el MIME validado y la extensión correspondiente. |
| `POST /api/incidents/reports/duplicate-candidates` | Recibe `categoryCode`, `latitude` y `longitude`. Devuelve `{ "candidates": [] }` o candidatos con `incidentId`, `categoryCode`, `distanceMeters`, `score` y `confidence`. |

### MinIO

Incident usa `ObjectStorage__Endpoint`, `ObjectStorage__AccessKey` y `ObjectStorage__SecretKey`. `ObjectStorage__EvidenceBucket` selecciona el bucket privado, `urbango-incident-evidence` por defecto. Incident lo verifica o lo crea al usarlo. El bucket dedicado debe carecer de una política de acceso. Las descargas se sirven desde Incident y las respuestas omiten las claves internas.

Se aceptan JPEG, PNG y WebP hasta 16 millones de píxeles. Los límites predeterminados son 10 MiB por imagen y tres imágenes por reporte. `Evidence__MaxBytes` y `Evidence__MaxPerReport` admiten hasta 20 MiB y 20 imágenes. La API valida el contenido y recodifica un fotograma sin metadatos. Conserva el nombre original saneado y genera una clave basada en UUID. Un archivo vacío, inválido o fuera de los límites de decodificación devuelve 400. Un exceso de bytes recibidos devuelve 413, otro tipo de formulario devuelve 415 y superar el número de evidencias devuelve 409.

PostgreSQL reserva la clave y la huella de la imagen normalizada antes de escribir en MinIO. Las cargas paralelas toman un bloqueo por reporte y el mismo contenido reutiliza su reserva. Las lecturas muestran solo evidencias confirmadas. Si falla la carga o el guardado final, un reintento recupera la reserva. Cada cinco minutos se revisan las reservas pendientes con más de una hora. Si el borrado del objeto falla, se conserva la reserva. MinIO indisponible devuelve 503.

### Candidatos y confirmación

Incident valida el territorio y consulta `POST /internal/duplicates/candidates` de Geospatial con el token del backend `GEOSPATIAL_INTERNAL_TOKEN` y un timeout de cuatro segundos. Geospatial calcula la distancia, la puntuación y la confianza. Incident verifica con sus datos que el candidato siga en `Pending` o `InReview` y coincida con el municipio y la categoría. La respuesta omite los datos de los autores. Una búsqueda sin coincidencias devuelve 200 y una lista vacía, y Geospatial indisponible devuelve 503.

Para confirmar una elección explícita, envía `existingIncidentId` al crear el reporte y un UUID en la cabecera `Idempotency-Key`. Incident vuelve a consultar Geospatial y verifica su propio agregado antes de vincular. Cada autor conserva su reporte, y el incidente incrementa su revisión y conserva su historial. La primera solicitud devuelve 201, una repetición idéntica devuelve 200 y un candidato incompatible o la reutilización de una clave para otro contenido devuelve 409. El alta sin `existingIncidentId` sigue creando un incidente nuevo.

```powershell
$point = @{ categoryCode = 'pothole'; latitude = 19.53; longitude = -96.92 }
Invoke-RestMethod "$base/api/incidents/reports/duplicate-candidates" -Method Post -Headers $headers -ContentType 'application/json' -Body ($point | ConvertTo-Json)

# Usa en $selectedId el UUID elegido por el ciudadano, si corresponde.
$linked = $point + @{ title = 'Bache en la calle'; description = 'El bache continúa'; existingIncidentId = $selectedId }
$createHeaders = $headers.Clone()
$createHeaders['Idempotency-Key'] = [guid]::NewGuid().ToString()
Invoke-RestMethod "$base/api/incidents/reports" -Method Post -Headers $createHeaders -ContentType 'application/json' -Body ($linked | ConvertTo-Json)

$evidence = "$base/api/incidents/reports/$($created.id)/evidence"
curl.exe --fail-with-body -H "Authorization: Bearer $accessToken" -F "file=@foto.png" $evidence
$list = Invoke-RestMethod $evidence -Headers $headers
if ($list.items.Count -gt 0) {
    Invoke-WebRequest "$evidence/$($list.items[0].id)" -Headers $headers -OutFile evidencia.png
}
```

Hasta la publicación de eventos de la Fase 5, los nuevos incidentes no aparecen automáticamente en la búsqueda de coincidencias ni en el mapa público.

## Gestión municipal y órdenes

Todas las operaciones requieren un Bearer vigente. Incident pide a Identity el perfil mediante `/me` y comprueba el rol actual en `/municipalities/{id}/access`. El rol `municipal` autoriza la gestión dentro de ese municipio. El rol `worker` autoriza solo el acceso a órdenes asignadas al UUID de la sesión en ese municipio. La asignación consulta además `/municipalities/{id}/staff`, que devuelve personal activo y verificado. Los permisos se consultan en cada operación. El municipio de la ruta delimita la consulta y el actor siempre se obtiene de Identity.

### Flujo y transiciones

| Incidente | Operación y actor |
| --- | --- |
| `Pending → InReview` | El personal municipal inicia la revisión. |
| `InReview → Rejected` | El personal municipal registra la decisión de rechazo y su motivo. |
| `InReview → Assigned` | El personal municipal asigna a un trabajador autorizado. Se crean la orden y su primera entrada de actividad en la misma transacción que el cambio de incidente. |
| `Assigned → InProgress` | El trabajador asignado inicia la orden. Se actualizan ambos estados y sus historiales en la misma transacción. |
| `InProgress → Resolved` | El personal municipal aprueba el resultado después de que la orden esté en `Completed`. |
| `Pending / InReview / Assigned / InProgress → Cancelled` | El personal municipal cancela con motivo. Si existe una orden sin completar, se cancela en la misma transacción. Una orden ya completada queda disponible para resolución administrativa. |

`Resolved`, `Rejected` y `Cancelled` son estados terminales. El progreso operativo se registra entre 0 y 99 y puede permanecer igual para añadir una observación. La finalización registra el 100 %, cambia la orden a `Completed` y deja el incidente en `InProgress` hasta la resolución municipal. La bitácora de orden registra asignación, inicio, avances, finalización o cancelación. Observaciones hasta 1000 caracteres. Todas las mutaciones requieren la revisión vigente del incidente o de la orden, según la ruta.

### Rutas y respuestas

Las rutas municipales usan el prefijo `/api/incidents/municipalities/{municipalityId}`. Las rutas de cuadrilla usan `/api/incidents/worker/municipalities/{municipalityId}/orders`.

| Portal | Método y ruta relativa | Cuerpo y resultado |
| --- | --- | --- |
| Municipal | `GET /incidents` | Filtra por `status`, `categoryCode`, `from` inclusivo, `to` exclusivo y `folio` exacto de cualquier reporte asociado. Fechas de creación ISO 8601 y `order=asc\|desc`. Devuelve incidentes y su revisión. |
| Municipal | `GET /incidents/{id}`, `/reports`, `/history` | Detalle geográfico y administrativo, reportes asociados e historial de estados, respectivamente. |
| Municipal | `POST /incidents/{id}/status` | `{"status":"InReview","revision":2,"observation":"Revisión iniciada"}`. También admite las decisiones `Rejected`, `Cancelled` y `Resolved` cuando corresponde. Devuelve incidente actualizado. |
| Municipal | `POST /incidents/{id}/orders` | `{"workerId":"<uuid>","revision":3,"observation":"Atender la vía"}`. Devuelve 201 con la orden y `Location`. |
| Municipal | `GET /orders`, `/orders/{id}`, `/orders/{id}/activity` | Bandeja con filtro opcional `status`, detalle `{"order":{...},"incident":{...}}` y bitácora. |
| Municipal | `GET /incidents/{id}/reports/{reportId}/evidence`, `/evidence/{evidenceId}` | Metadatos del reporte asociado y descarga privada. |
| Cuadrilla | `GET /`, `/history`, `/{id}`, `/{id}/activity` | Órdenes vigentes, historial de órdenes finalizadas o canceladas, detalle con ubicación del incidente y bitácora propia. Las listas admiten filtro `status`. |
| Cuadrilla | `POST /{id}/start`, `/{id}/complete` | `{"revision":1,"observation":"Llegada al sitio"}` con la revisión vigente. Devuelve la orden actualizada. |
| Cuadrilla | `POST /{id}/progress` | `{"revision":2,"progress":40,"observation":"Reparación en curso"}`. Devuelve la orden actualizada. |
| Cuadrilla | `GET /{id}/evidence`, `/{id}/evidence/{evidenceId}` | Metadatos de evidencias ciudadanas del incidente de la orden y descarga privada. |

Los listados usan `limit` (1 a 100, predeterminado 20), `offset` (0 a 100 000) y devuelven `{"items":[...],"nextOffset":null}` al llegar al final. La bandeja municipal de incidentes ordena por fecha de creación descendente por defecto. Las órdenes vigentes y del municipio ordenan por asignación reciente. El historial del trabajador ordena por última actualización. Las evidencias operativas de reparación están previstas para la Fase 6.

Las lecturas y actualizaciones válidas devuelven 200. Los códigos de error son 400 para datos inválidos, 401 para sesión ausente o rechazada, 403 para rol o cuenta sin autorización, 404 para recursos fuera del alcance de la ruta, 409 para transiciones, asignaciones duplicadas o revisiones incompatibles, 415 para un cuerpo que no sea JSON, 422 para trabajador inelegible y 503 si no se puede verificar Identity o acceder a MinIO.

### Eventos previstos para la Fase 5

- Los cambios guardados en el historial necesitarán `IncidentStatusChangedV1`. La resolución administrativa necesitará además `IncidentResolvedV1`, según el contrato de Geospatial.
- Los cambios que afecten a la elegibilidad para confirmar un incidente necesitarán `IncidentCommunitySnapshotV1` con los autores y la revisión del incidente. También lo requieren el alta y la vinculación de autores.
- La asignación y los cambios que requieran avisos necesitarán `IncidentNotificationRequestedV1` individual para los destinatarios pertinentes. Los autores salen de los reportes y el trabajador de la orden guardada.
- La publicación y el outbox de RabbitMQ quedan en la Fase 5. La finalización operativa por sí sola no emite una resolución.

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

EF Core registra las migraciones en `__EFMigrationsHistory`. `CitizenReportFolios` agrega la secuencia `report_folio_seq`. `ReportEvidenceAndSubmissions` agrega `report_evidence`, dos columnas opcionales y un índice de idempotencia por ciudadano. `MunicipalWorkflowAndWorkOrders` agrega las tablas de órdenes y actividad, una FK que verifica el municipio del incidente y la revisión opcional en el historial existente. Las filas existentes se conservan y una segunda ejecución aplica solo las migraciones pendientes.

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

Para probar evidencias, MinIO y vinculación a través del Gateway, ejecuta `node backend/services/incident-service/tests/Verify-EvidenceAndDuplicates.mjs` desde la raíz con Compose activo, la migración aplicada y el bucket predeterminado. La prueba crea cuentas, proyecciones y objetos temporales que retira al terminar. xUnit comprueba la recuperación ante un fallo de PostgreSQL y la limpieza ante fallos controlados de almacenamiento.

Con Xalapa y Coatepec activos, ejecuta `node backend/services/incident-service/tests/Verify-MunicipalWorkflow.mjs` para comprobar el flujo con PostgreSQL, Identity y MinIO reales. Usa cuentas, roles, reportes y fotos exclusivos de esa ejecución y los retira al terminar. La prueba comprueba aislamiento, revocación de permisos, competencia entre asignaciones, actualización de avance, acceso a fotos y cierre administrativo. Las respuestas de error de Identity también se comprueban con respuestas controladas en xUnit.

## Fases siguientes

| Fase | Trabajo pendiente |
| --- | --- |
| 5 | Outbox y publicación a RabbitMQ para Geospatial, Community y Notification. |
| 6 | Evidencia de reparación, integración de los portales y pruebas de flujo completo. |

Las futuras integraciones seguirán los contratos ya definidos por [Geospatial](../geospatial-service/INCIDENT-INTEGRATION.md), [Community](../community-service/COMMUNITY-INTEGRATION.md) y [Notification](../notification-service/NOTIFICATION-INTEGRATION.md).
