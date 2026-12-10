# Incident Service

Incident conserva reportes ciudadanos e incidentes municipales en PostgreSQL. Permite registrar y consultar reportes propios, adjuntar fotos y videos privados en MinIO, vincular posibles duplicados y gestionar la revisión municipal, la asignación y la reparación.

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
| `reports` | UUID, folio, ciudadano, incidente, título, descripción, fecha UTC y ubicación postal opcional asociada al reporte. | Folio único. FK a `incidents`. Las coordenadas propias son opcionales para reportes históricos y se guardan como par válido. |
| `report_evidence` | UUID, reporte, clave de objeto, nombre saneado, MIME, tamaño, huella, fechas UTC, disponibilidad y consentimiento explícito por archivo. | FK restringida a `reports`. Clave de objeto única y huella única por reporte. Pueden autorizarse fotos JPEG, PNG y WebP y videos MP4 y WebM listos. Las evidencias nuevas son privadas por defecto. |
| `incident_status_history` | UUID, incidente, estado anterior y nuevo, actor opcional, fecha UTC y observación opcional. | FK a `incidents`. Restricción de estados válidos y distintos. Índices por incidente y fecha, y actor y fecha. |
| `work_orders` | UUID, incidente, municipio, trabajador asignado, asignador, fechas UTC, estado operativo, avance y revisión. | Una orden por incidente en esta fase. La FK compuesta exige que el municipio de la orden coincida con el del incidente. |
| `work_order_activity` | UUID, orden, revisión, acción, actor, fecha UTC, avance y observación. | FK restringida a `work_orders` y revisión única por orden. |

Un incidente puede reunir varios reportes. Cada reporte conserva sus UUID, autor, folio y texto original. Las FK locales restringen el borrado de un incidente con reportes o historial. Los UUID de ciudadanos, actores y municipios son referencias externas que no duplican datos personales de Identity. PostgreSQL conserva los metadatos de las fotos y MinIO almacena su contenido.

Los estados se almacenan con los nombres `Pending`, `InReview`, `Assigned`, `InProgress`, `Resolved`, `Rejected` y `Cancelled`. Un incidente nuevo inicia en `Pending` con revisión 1. Al asociar un reporte o cambiar el estado, la revisión aumenta y la fecha de actualización conserva la más reciente. Cada cambio registra su revisión en el historial. EF Core usa las revisiones del incidente y de la orden como tokens de concurrencia.

El catálogo incluye `pothole`, `street-lighting`, `water-leak`, `power-outage`, `waste` y `other`. Las sugerencias mantienen su conjunto de términos y su comportamiento. Las coordenadas aceptan latitudes de −90 a 90 y longitudes de −180 a 180. El dominio normaliza las fechas a UTC.

## API de reportes ciudadanos

El Gateway expone `/api/incidents`. Todas las rutas de reportes requieren `Authorization: Bearer <token>`. Incident consulta `GET /me` de Identity por solicitud. Identity valida la firma, la vigencia del token, la sesión y que la cuenta esté activa y verificada. El UUID devuelto por Identity limita altas y lecturas. El alta admite los cinco campos originales y los campos opcionales `existingIncidentId` y `address`.

| Método y ruta | Resultado |
| --- | --- |
| `POST /api/incidents/reports` | `201 Created` con el reporte y `Location` al detalle. |
| `POST /api/incidents/reports/location` | Recibe `latitude` y `longitude`. Valida cobertura con Geospatial y devuelve el UUID municipal, `addressStatus` y una sugerencia opcional. |
| `GET /api/incidents/reports?limit=20&offset=0` | `200 OK` con `items` y `nextOffset`, que vale `null` en la última página. |
| `GET /api/incidents/reports/{id:guid}` | `200 OK` con el reporte propio o `404` si no existe para el ciudadano autenticado. |

El título debe tener hasta 160 caracteres y la descripción hasta 500. Ambos son obligatorios y conservan el texto ingresado. `categoryCode` debe pertenecer al catálogo y las coordenadas WGS 84 deben ser números JSON finitos. La lista ordena por fecha descendente y desempata por UUID en el mismo sentido. Admite `limit` de 1 a 100 y `offset` de 0 a 100 000.

Incident valida la ubicación antes de reservar el folio. Envía las coordenadas a `POST /locations/validate` de Geospatial. Acepta `inside` y una frontera con municipio inequívoco (`boundary`), y persiste el UUID declarado por Geospatial. Una llamada territorial tiene tres segundos de timeout y un reintento con espera breve si la dependencia no está disponible. Identity usa cinco segundos. Las cancelaciones se propagan. En Compose los clientes usan `http://identity-service:8080` y `http://geospatial-service:8080`. Fuera de Compose las direcciones se pueden configurar con `Identity__BaseUrl` y `Geospatial__BaseUrl`.

Cada reporte nuevo conserva el punto que eligió su autor, incluso si se vincula a un incidente existente. Los reportes históricos devuelven el punto del incidente y `address: null`. La migración `20261207011323_AddCitizenReportAddress` agrega las columnas opcionales y conserva los registros anteriores. El nombre de municipio en la dirección es texto y el UUID municipal proviene siempre de la validación territorial.

### Dirección automática

Incident envía exclusivamente las coordenadas del punto validado a una instancia privada de Nominatim compatible con `/reverse` y `jsonv2`. El Compose local incluye el perfil opcional `geocoding`, basado en `mediagis/nominatim:5.3`, con el extracto de México de Geofabrik, el estilo `address`, actualizaciones de datos y un volumen persistente independiente. La primera importación descarga un extracto de aproximadamente 620 MB y puede tardar; no es necesaria para arrancar UrbanGo. El servicio no se inicia con el Compose normal.

Para activar la instancia local en PowerShell:

```powershell
docker compose --profile geocoding up -d nominatim
docker compose logs -f nominatim
# Espera a que termine la importación inicial y el API de Nominatim quede disponible; Ctrl+C solo detiene la lectura de logs.
docker compose build incident-service geospatial-service frontend
docker compose run --rm --no-deps incident-service migrate
docker compose --profile geocoding up -d --no-deps incident-service geospatial-service frontend
```

El comando `migrate` aplica las migraciones de Incident, incluida la nueva columna de consentimiento; el valor predeterminado mantiene privadas todas las fotografías anteriores. No inicia ni modifica volúmenes de PostgreSQL, RabbitMQ o MinIO. Para actualizar la API sin activar el geocodificador local, utiliza los mismos comandos `build` y `migrate`, y luego ejecuta `docker compose up -d --no-deps incident-service geospatial-service frontend`.

Compose configura Incident con `http://nominatim:8080/reverse` por defecto. El puerto `8081` queda limitado a localhost para comprobar el API; el contenedor Incident se comunica con Nominatim por la red interna. El volumen `nominatim_data` conserva la base geográfica entre reinicios. No borres ese volumen para actualizar el software. Si ya tienes un Nominatim privado, omite el perfil y define `INCIDENT_REVERSE_GEOCODING_ENDPOINT` en la sesión que ejecuta Compose con la URL completa, por ejemplo `http://host.docker.internal:8081/reverse`; para un servidor fuera de Docker usa una URL HTTPS. También se puede reemplazar el extracto con `NOMINATIM_PBF_URL` y, si aplica, `NOMINATIM_REPLICATION_URL`. No se requiere modificar `.env`. No configures el servicio público de OpenStreetMap: el endpoint lo rechaza para no enviar coordenadas ciudadanas a un proveedor compartido. [API de geocodificación inversa](https://nominatim.org/release-docs/latest/api/Reverse/) · [Política del servidor público](https://operations.osmfoundation.org/policies/nominatim/).

La respuesta indica `suggested`, `no_address`, `not_configured`, `busy` o `unavailable`. Cualquier dato ausente queda vacío. Nominatim busca un objeto cercano y su dirección puede corresponder a otro inmueble. La consulta tiene cuatro segundos de timeout, una petición simultánea y un máximo de una nueva petición por segundo por instancia de Incident. Reutiliza hasta 4096 respuestas durante 24 horas. Los despliegues con réplicas deben aplicar el límite agregado que corresponda en el proveedor o en un proxy compartido.

El alta y las lecturas propias admiten un objeto `address` con `street`, `exteriorNumber`, `neighborhood`, `postalCode`, `municipality`, `state` y `reference`. La referencia se captura manualmente. Calle, colonia, municipio y estado admiten hasta 160 caracteres; número exterior hasta 32, código postal hasta 16 y referencia hasta 300. Los valores en blanco se guardan como nulos. Una dirección válida se puede guardar aunque el geocodificador falle.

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
    address = @{ street = 'Avenida Xalapa'; reference = 'Frente a una farmacia' }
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

El informe privado queda disponible al confirmar el alta. Sus eventos se publican de forma asíncrona. Geospatial proyecta la creación en `Pending` y permite buscar posibles duplicados según sus reglas. El mapa público muestra únicamente incidentes visibles según el estado y la cobertura de Geospatial.

## Evidencias y vinculación de reportes

Todas las rutas nuevas requieren una sesión verificada de Identity. La API devuelve 404 si el reporte o la evidencia están fuera del alcance del ciudadano.

| Método y ruta | Resultado |
| --- | --- |
| `POST /api/incidents/reports/{id}/evidence` | Recibe un archivo en el campo `file` de un formulario multipart. Devuelve 201 con `Location` o 200 con la evidencia existente si se repite el contenido. |
| `GET /api/incidents/reports/{id}/evidence` | Devuelve `{ "items": [] }` con `id`, `reportId`, `originalName`, `mimeType`, `size`, `createdAt`, `kind` (`image` o `video`) y `publiclyVisible`. |
| `GET /api/incidents/reports/{id}/evidence/{evidenceId}` | Descarga privada de fotos. Para video sirve contenido reproducible desde MinIO, admite `Range` y ofrece `?download=1` para descargar como adjunto. |
| `HEAD /api/incidents/reports/{id}/evidence/{evidenceId}` | Devuelve tipo y tamaño del objeto autorizado sin transferir el contenido. |
| `PUT /api/incidents/reports/{id}/evidence/{evidenceId}/publication` | El propietario elige el booleano `publiclyVisible` por foto o video. |
| `POST /api/incidents/reports/{id}/evidence/{evidenceId}/playback` | Comprueba Bearer, propiedad y tipo de evidencia, y responde 204 con una cookie temporal de video. |
| `GET/HEAD /api/incidents/reports/{id}/evidence/{evidenceId}/playback` | Autoriza la cookie de esa evidencia, comprueba otra vez sesión y propiedad, y reutiliza el streaming privado y HTTP Range. |
| `GET /api/incidents/public/incidents/{incidentId}/evidence` | Lista evidencias listas y autorizadas. Devuelve solo ID y MIME y funciona sin sesión. |
| `GET /api/incidents/public/incidents/{incidentId}/evidence/{evidenceId}` | Devuelve una copia recodificada de la foto o transmite el video procesado. Para video admite `Range` y responde `206` cuando corresponde. Comprueba el permiso en cada solicitud y usa `Cache-Control: no-store`. Los incidentes rechazados y cancelados quedan fuera del acceso público. |

La migración `20261210180000_PublicVideoConsent` amplía la restricción de publicación y conserva las filas y los archivos. Los videos existentes mantienen su consentimiento privado. Al revertir la migración se desactivan los permisos de video y se restaura la restricción anterior. Las fotos conservan su consentimiento.
| `POST /api/incidents/reports/duplicate-candidates` | Recibe `categoryCode`, `latitude` y `longitude`. Devuelve `{ "candidates": [] }` o candidatos con `incidentId`, `categoryCode`, `distanceMeters`, `score` y `confidence`. |

Las fotos nunca se publican automáticamente. Cada fila nueva y cada foto histórica quedan con `publiclyVisible: false` hasta que el propietario lo autorice desde sus reportes. La ruta pública excluye videos, evidencias incompletas e incidentes rechazados o cancelados. El servidor solo devuelve bytes de imagen recodificados en un formato permitido, con nombre genérico y sin metadatos de origen. El propietario puede retirar el permiso en cualquier momento; las rutas autenticadas de originales siguen siendo privadas.

### MinIO

Incident usa `ObjectStorage__Endpoint`, `ObjectStorage__AccessKey` y `ObjectStorage__SecretKey`. `ObjectStorage__EvidenceBucket` selecciona el bucket privado, `urbango-incident-evidence` por defecto. Incident lo verifica o lo crea al usarlo. El bucket dedicado debe carecer de una política de acceso. Las descargas se sirven desde Incident y las respuestas omiten las claves internas.

| Tipo | Formatos recibidos | Valor predeterminado | Configuración y máximo permitido |
| --- | --- | --- | --- |
| Imagen | JPEG, PNG, WebP | 10 MiB por archivo y 3 por reporte | `Evidence__MaxBytes` hasta 20 MiB y `Evidence__MaxPerReport` hasta 20. |
| Video | MP4, WebM, MOV compatible | 100 MiB por archivo y 2 por reporte | `Evidence__MaxVideoBytes` hasta 200 MiB y `Evidence__MaxVideosPerReport` hasta 10. |

Las fotos mantienen el límite de 16 millones de píxeles y la recodificación original. Para video, Incident identifica el contenedor, valida y decodifica los flujos y guarda MP4 con H.264 y AAC o WebM con VP8 y Opus. Conserva la primera pista de video y la primera de audio, si existe, y retira metadatos, subtítulos y pistas adicionales. Admite hasta cinco minutos y 8 847 360 píxeles por cuadro, con hasta 4096 píxeles por lado. El resultado conserva la proporción y reduce a 1920 píxeles por lado cuando hace falta. El tamaño normalizado también debe caber en el límite configurado. El Gateway amplía el límite solo para la ruta de carga de evidencia.

La imagen Docker de Incident incluye FFmpeg y FFprobe. Fuera de Docker deben estar en `PATH` o configurarse con rutas absolutas en `Evidence__FfmpegPath` y `Evidence__FfprobePath`. El procesamiento usa archivos temporales privados, dos cupos paralelos por instancia, un plazo de diez minutos para recibir y guardar la evidencia y un máximo de tres minutos para procesar el video. El proceso multimedia recibe un entorno reducido y usa protocolos de entrada locales. Las fotos autorizadas se decodifican y recodifican para servir una copia pública sin metadatos; esto no modifica el objeto privado de MinIO. Los MOV de iPhone con encabezado QuickTime compatible, incluidos los codificados en HEVC, se convierten a MP4 H.264. La conversión no conserva HDR original, datos auxiliares ni pistas múltiples. Formatos como AVI, MKV general y QuickTime sin encabezado compatible no se admiten. La reproducción de WebM depende de los códecs disponibles en el dispositivo. [Selección de códecs para navegador](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API/Codec_selection)

La respuesta de video admite un rango por solicitud. Devuelve 206 con `Content-Range` para rangos válidos y 416 para rangos inválidos. El reproductor ciudadano usa una cookie `HttpOnly`, `SameSite=Strict`, sin dominio explícito y con ruta específica de la evidencia. Tiene una vigencia máxima de 10 minutos y deja de autorizar nuevos rangos cuando Identity rechaza el Bearer encapsulado o se pierde el acceso al reporte. En producción requiere HTTPS, con excepción local en Development para los orígenes HTTP de Vite en localhost y 127.0.0.1. Las réplicas de Incident deben compartir el anillo de claves de Data Protection o mantener afinidad durante la reproducción. Los endpoints originales y los municipales y operativos siguen usando Bearer.

Un cuerpo vacío o inválido devuelve 400, un exceso de tamaño 413, otro tipo de formulario 415, y un límite por tipo agotado 409. La falta de autenticación devuelve 401 y un reporte de otro ciudadano o una orden que no le corresponde devuelve 404. Una carga que agota su plazo devuelve 408. Fallos de disponibilidad de MinIO o del procesador multimedia devuelven 503.

PostgreSQL reserva la clave y la huella antes de escribir en MinIO. Las fotos se identifican por su contenido normalizado y los videos por los bytes recibidos, de forma que los reintentos de un mismo archivo reutilicen su reserva. Las escrituras usan un bloqueo por reporte y comprueban el cupo por tipo. Las lecturas muestran solo evidencias confirmadas. Si falla la carga o el guardado final, un reintento recupera la reserva. Cada cinco minutos se revisan las reservas pendientes con más de una hora. Si el borrado del objeto falla, se conserva la reserva. La migración `AddVideoEvidenceKind` clasifica registros anteriores como imágenes y conserva su clave, tamaño y estado.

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
curl.exe --fail-with-body -H "Authorization: Bearer $accessToken" -F "file=@video.mov" $evidence
$list = Invoke-RestMethod $evidence -Headers $headers
if ($video = $list.items | Where-Object kind -eq video | Select-Object -First 1) {
    curl.exe --dump-header - --range 0-1023 -H "Authorization: Bearer $accessToken" "$evidence/$($video.id)" --output fragmento.bin
}
```

La búsqueda de coincidencias depende de que Geospatial haya consumido la creación. Puede devolver una lista vacía durante ese intervalo.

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

## Eventos y RabbitMQ

```mermaid
flowchart LR
    Operation["Alta, vínculo o gestión"] --> Transaction["Transacción PostgreSQL"]
    Transaction --> Domain["Incidente, reportes e historial"]
    Transaction --> Outbox["incident_outbox"]
    Outbox --> Publisher["Worker de Incident"]
    Publisher --> Rabbit["RabbitMQ · confirmación del broker"]
    Rabbit --> Geo["Geospatial · proyección"]
    Rabbit --> Community["Community · snapshot"]
    Rabbit --> Notification["Notification · bandeja"]
    Community --> Priority["Cola de prioridad"]
    Priority --> Inbox["Inbox y prioridad en Incident"]
```

| Evento V1 | Destino | Operación |
| --- | --- | --- |
| `IncidentCreatedV1` | Exchange directo durable `urbango.incidents.v1`, clave `incident.created.v1` | Alta que crea un incidente. Usa su categoría, municipio y coordenadas autoritativas. |
| `IncidentStatusChangedV1` | Mismo exchange, `incident.status-changed.v1` | Revisión, rechazo, asignación, inicio, cancelación o resolución administrativa. Incluye estado anterior y nuevo. |
| `IncidentResolvedV1` | Mismo exchange, `incident.resolved.v1` | Resolución administrativa. Se publica después del cambio de estado de esa misma operación. |
| `IncidentCommunitySnapshotV1` | Exchange predeterminado, cola durable `urbango.community.incident-snapshots.v1` | Alta, vinculación y cambios de elegibilidad. Incluye todos los autores de PostgreSQL y la revisión del incidente. |
| `IncidentNotificationRequestedV1` | Exchange predeterminado, cola durable `urbango.notification.incident.v1` | `incident-created` al autor inicial, `status-changed` a los autores, `incident-resolved` en la resolución y `work-assigned` al responsable autorizado. |
| `IncidentCommunityPriorityChangedV1` | Consumo en la cola durable `urbango.incident.community-priority.v1` | Actualiza el puntaje y la revisión comunitaria en Incident. |

Community sigue aplicando sus propias reglas de confirmación. Incident mantiene abierto el snapshot durante `Pending`, `InReview`, `Assigned` e `InProgress`, y lo cierra en estados terminales. Cada vínculo vuelve a enviar el conjunto completo de autores y conserva el incidente original. Los avances y la finalización operativa modifican la orden. La resolución administrativa genera el aviso específico, y un destinatario que sea a la vez autor y responsable recibe solo el aviso de asignación para esa operación. Notification decide si los cambios de estado opcionales se muestran según las preferencias de la cuenta.

### Entrega y recuperación

La migración `IncidentOutboxAndCommunityInbox` agrega `incident_outbox`, `community_priority_inbox` e `incident_community_priority` en `incident_db`. El alta, el historial, la revisión y las filas del Outbox comparten transacción. Las escrituras concurrentes comprueban la revisión de los registros afectados antes de insertar eventos dependientes.

El publicador selecciona el primer pendiente por incidente en orden de revisión y posición. `FOR UPDATE SKIP LOCKED` permite que varias instancias procesen incidentes distintos. Se envía JSON persistente con `mandatory` y el UUID del evento en `MessageId`. La fila se marca publicada después de la confirmación del broker. Los cambios de estado de Geospatial reciben marcas UTC estrictamente crecientes a precisión de microsegundos. Si el proceso cae tras la confirmación y antes del commit en PostgreSQL, el mensaje puede volver a publicarse con el mismo UUID.

Cada intento tiene un plazo de 10 segundos y el reintento espera de dos segundos a cinco minutos con retroceso exponencial. Los pendientes se conservan aunque el broker tarde en volver. El worker abre una conexión nueva tras un fallo. Para diagnosticar, revisa `PublishedAt`, `Attempts`, `NextAttemptAt` y la clase de error en `LastError`. Un pendiente bloquea los eventos posteriores del mismo incidente hasta confirmarse. Tras restaurar RabbitMQ y la topología, el worker continúa por sí solo con las mismas filas. Las filas publicadas sirven de registro de auditoría y se conservan en esta fase.

El consumidor de prioridad valida el UUID, el municipio, la revisión y el nivel. El Inbox deduplica por `EventId` y el guardado condicional conserva la mayor revisión del incidente. Confirma la entrega tras la transacción. Los mensajes inválidos se rechazan sin reencolar, y un fallo transitorio deja la entrega sin confirmar para su reintento. La prioridad comunitaria se guarda en una tabla separada del flujo operativo.

### Configuración y expedientes anteriores

Compose proporciona `RabbitMq__Host`, `RabbitMq__Username` y `RabbitMq__Password`. El puerto opcional `RabbitMq__Port` es 5672. `RabbitMq__IncidentExchange` y `RabbitMq__GeospatialQueue` pueden apuntar a una topología de pruebas coordinada con Geospatial. Incident comprueba la cola de Geospatial con una declaración pasiva y confirma el enrutamiento con `mandatory`. Geospatial declara y vincula su propia cola quorum. Community y Notification deben tener aplicados sus esquemas operativos según sus guías.

La migración no genera eventos históricos. Se comprobó que el entorno local carecía de incidentes previos al aplicarla. Para otro entorno, haz un inventario de los UUID existentes y compara las proyecciones mediante interfaces autorizadas. Con un proceso de backfill separado y en coordinación con los consumidores, registra en Outbox la creación original con su UUID, coordenadas y fecha inmutables, los estados históricos con sus fechas y un snapshot actual con la revisión y autores de PostgreSQL. Usa identificadores estables y un registro de backfill por incidente para poder repetir la operación. Conserva las fechas históricas y valida previamente cualquier empate de estados a precisión de microsegundos. Excluye avisos históricos de Notification. Ejecuta la conciliación antes de habilitar mutaciones para esos incidentes, de modo que la creación preceda a los cambios pendientes.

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

EF Core registra las migraciones en `__EFMigrationsHistory`. La migración de eventos agrega las tres tablas descritas en la sección anterior. Las filas existentes se conservan y una segunda ejecución aplica solo las migraciones pendientes.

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

Con Xalapa y Coatepec activos, ejecuta `node backend/services/incident-service/tests/Verify-MunicipalWorkflow.mjs`. Comprueba la creación, la prioridad devuelta por Community, la concurrencia municipal, MinIO, el estado público de Geospatial tras iniciar y resolver, y la bandeja de Notification. Las tres pruebas de Compose esperan confirmación y aplicación de los eventos propios antes de limpiar sus datos. Ejecútalas en secuencia para respetar el límite de inicio de sesión de Identity.

Ejecuta `node backend/services/incident-service/tests/Verify-MunicipalWorkflow.mjs --media` con la migración aplicada y el Gateway actualizado para añadir cobertura de MP4, WebM, MOV/HEVC, límites, reintentos, rangos y permisos de los tres portales. Genera los videos temporales con el FFmpeg del contenedor de Incident y retira sus archivos y registros. `INCIDENT_TEST_MEDIA_CONTAINER` permite indicar un contenedor alternativo de Incident y `INCIDENT_TEST_GATEWAY` su Gateway de prueba.

xUnit cubre el rollback conjunto, la publicación concurrente ordenada, la recuperación del Inbox, los reintentos y la deduplicación. Para ejecutar también el caso de RabbitMQ, ejecuta la suite desde un entorno con acceso AMQP al broker y configura `INCIDENT_TEST_RABBIT_HOST`, `INCIDENT_TEST_RABBIT_USER` e `INCIDENT_TEST_RABBIT_PASSWORD` mediante el entorno. Ese caso usa un exchange y una cola temporales, comprueba una conexión fallida y un mensaje sin ruta, y confirma la recuperación con el mismo UUID sin detener el broker de Compose.

## Fases siguientes

| Fase | Trabajo pendiente |
| --- | --- |
| 6 | Evidencia de reparación, integración de los portales y pruebas de flujo completo. |

Las futuras integraciones seguirán los contratos ya definidos por [Geospatial](../geospatial-service/INCIDENT-INTEGRATION.md), [Community](../community-service/COMMUNITY-INTEGRATION.md) y [Notification](../notification-service/NOTIFICATION-INTEGRATION.md).
## Prioridad operativa sugerida

Incident calcula la prioridad al consultar la bandeja municipal. La recomendación ayuda a ordenar la revisión de casos y es independiente del nivel comunitario, de cualquier evaluación oficial de gravedad y del flujo de asignación. La consulta admite `Pending`, `InReview`, `Assigned` e `InProgress`. Los estados terminales quedan fuera de la clasificación.

### Metodología `municipal-v1`

La puntuación es la suma de los puntos de cada factor, con piso de cero y máximo posible de 100. La respuesta incluye la hora UTC del cálculo, la configuración efectiva, los puntos de cada factor, su disponibilidad y una explicación. Los valores predeterminados son los siguientes.

| Factor | Puntos |
|---|---|
| Antigüedad | 2 por cada 24 horas completas desde la creación, hasta 35 |
| Confirmaciones | 2 por confirmación registrada en Community, hasta 20 |
| Concentración | 3 por pertenecer a un grupo DBSCAN, o 6, 12 o 20 si ese grupo es un hotspot bajo, medio o alto. Un incidente aislado suma 0 |
| Categoría | 0 por defecto en todas las categorías. Cada código del catálogo admite un peso operativo de 0 a 10 |
| Estado | 15 en `Pending`, 12 en `InReview`, 5 en `Assigned` y 3 en `InProgress` |
| Orden | −8 si hay orden `Assigned` o `InProgress`. La recomendación indica seguir esa orden. Si terminó, indica revisar el resultado |

El nivel sugerido es `low` de 0 a 29, `medium` de 30 a 54 y `high` desde 55. Configura `Prioritization:AgeDailyPoints` (1–35), `ConfirmationPoints` (1–20), `ActiveOrderPenalty` (0–25), `MediumThreshold` y `HighThreshold` (umbrales crecientes entre 1 y 100) dentro de la sección `Prioritization` de Incident. Por ejemplo, `Prioritization__CategoryWeights__pothole=4` asignaría 4 puntos operativos a esa categoría. Por defecto las categorías tienen el mismo peso. Los valores se validan al iniciar el servicio.

### Datos y límites

Incident lee su propia proyección de `IncidentCommunityPriorityChangedV1`. El campo `CommunityScore` del evento es el número de confirmaciones cuando Community publica el cambio. La respuesta separa `confirmations`, `communityPriority` y `communityUpdatedAt` de `score` y `level`. Si aún no se recibió un evento, el recuento y el nivel son `null` y el factor se marca como no disponible. Si llega un recuento de cero, se devuelve `0`. En una interrupción de Community, se presenta el último dato recibido y su fecha. El cálculo funciona con esa proyección, sin una consulta HTTP a Community por incidente.

Geospatial ejecuta una consulta interna por página con el mismo DBSCAN y la misma clasificación de hotspots de los endpoints espaciales. Por defecto usa todos los incidentes activos proyectados del municipio dentro de los últimos 30 días, `epsMeters=150` y `minPoints=3`. La pertenencia se basa en UUID, por lo que cambiar los filtros de la bandeja no recalcula los grupos para cada subconjunto. Si el incidente está fuera de la ventana o aún no fue proyectado, su concentración es `null`. El estado de Geospatial permite identificar indisponibilidad, municipio no disponible y exceso del límite de 3,000 puntos. Ante esos casos se puntúa con los demás factores, sin imputar un nivel espacial.

PostgreSQL aplica los filtros y ordena todo el conjunto filtrado antes de devolver la página. Ante empate, ordena primero por fecha de creación ascendente y luego por UUID ascendente. No se persisten puntuaciones. Cada página refleja su instante de cálculo y puede variar si cambian los incidentes o las proyecciones entre solicitudes.

### API municipal

`GET /api/incidents/municipalities/{municipalityId}/incidents/priorities`

Requiere una sesión activa de Identity, correo verificado y rol `municipal` para el UUID de la ruta. Devuelve `401` si no hay sesión válida, `403` si falta permiso, `503` si no se puede verificar en Identity y `400` si un filtro es inválido. La consulta no crea órdenes ni altera estados.

Filtros opcionales: `categoryCode`, `status`, `level=low|medium|high`, `order=asc|desc`, `offset` de 0 a 100,000 y `limit` de 1 a 100. Por defecto ordena por puntuación descendente y devuelve hasta 20 resultados. Un filtro por un estado terminal devuelve una página vacía.

```http
GET /api/incidents/municipalities/758e8050-dd8a-4d87-b831-8a690b2cbe8c/incidents/priorities?status=Pending&level=medium&limit=20
Authorization: Bearer <sesión municipal de Identity>
```

Campos de ejemplo de un elemento, con 12 días, cuatro confirmaciones y un resultado DBSCAN aislado. El resto de factores aparece en `items[].factors`, y el siguiente desplazamiento de la página aparece en `nextOffset`.

```json
{
  "incidentId": "a2f354ec-cbe2-4d59-a386-124a15472980",
  "categoryCode": "pothole",
  "status": "Pending",
  "latitude": 19.53,
  "longitude": -96.92,
  "ageDays": 12,
  "score": 47,
  "level": "medium",
  "confirmations": 4,
  "communityPriority": "medium",
  "concentration": "isolated",
  "hasActiveOrder": false,
  "suggestedAction": "review_for_assignment"
}
```

Las pruebas de `IncidentPriorityTests` cubren la ruta HTTP mediante un proceso aislado y respuestas controladas de Identity, el cliente de Geospatial y la clasificación sobre PostgreSQL real. Para la prueba relacional, configura `INCIDENT_TEST_CONNECTION` con una base de prueba separada llamada `incident_db` y aplica las migraciones existentes. Ejecuta la suite con `dotnet test backend/services/incident-service/tests/UrbanGo.Incident.Tests -c Release`.

## Recorridos sugeridos para órdenes de trabajo

Incident valida el acceso municipal mediante Identity y consulta en una sola lectura las órdenes seleccionadas y las coordenadas de sus incidentes. Cada solicitud abarca un solo trabajador, inferido del `WorkerId` de las órdenes. Son elegibles las órdenes `Assigned` e `InProgress` cuyo incidente está en el estado correspondiente. La consulta no guarda recorridos ni cambia asignaciones, órdenes o estados.

El planificador consulta la puntuación vigente de `municipal-v1` para los incidentes seleccionados. Un adaptador de infraestructura solicita a OSRM una matriz **Table** de distancias y tiempos dirigidos y una respuesta **Route** con tramos y geometría de la secuencia sugerida. **Nearest** solo se usa para identificar puntos no transitables cuando Table rechaza la matriz completa. Después se consulta una matriz reducida. Trip queda fuera porque sus criterios no representan las prioridades operativas ni el tratamiento de paradas excluidas.

### Preparar OSRM en desarrollo local

1. Solicita un extracto **OpenStreetMap PBF** con oeste `-97.16`, sur `19.30`, este `-96.74` y norte `19.65`. Cubre los límites de Xalapa y Coatepec y deja margen para accesos viales. Conserva el archivo y la referencia del extracto para poder reconstruir esa misma versión. La fuente cartográfica es **© OpenStreetMap contributors**, con licencia ODbL. La interfaz deberá presentar la atribución al mostrar un recorrido. [BBBike Extract](https://extract.bbbike.org/?lang=en) · [Licencia de OpenStreetMap](https://www.openstreetmap.org/copyright)
2. Desde la raíz del repositorio, prepara el grafo en un directorio nuevo. El script usa la imagen oficial `ghcr.io/project-osrm/osrm-backend:v26.11.0-debian`, el perfil `car.lua` y el preprocesamiento MLD en tres pasos. Conserva en el directorio de salida el extracto, los archivos del grafo y un manifiesto con su origen y SHA-256. El directorio predeterminado `.local/osrm` queda fuera de Git. [Proyecto OSRM](https://github.com/Project-OSRM/osrm-backend)

```powershell
.\scripts\prepare-osrm-graph.ps1 -Extract 'C:\datos\xalapa-coatepec.osm.pbf' -Source 'BBBike Extract, fecha e identificador del extracto descargado'
$env:INCIDENT_ROUTING_BASE_URL = 'http://osrm:5000'
docker compose --profile routing up -d osrm
docker compose --profile routing up -d --build --no-deps incident-service
```

Si preparas una versión nueva fuera del directorio predeterminado, fija `OSRM_DATA_DIR` a ese directorio antes de iniciar Compose. OSRM accede al grafo en modo de solo lectura, con dos hilos, dos CPU y 2 GiB de memoria. El servicio está en una red interna sin puertos publicados. Incident inicia con su configuración habitual cuando OSRM está deshabilitado o indisponible.

Para reactivar un grafo preparado en `.local/osrm/xalapa-coatepec-live` con Compose, utiliza estas variables de la sesión de PowerShell y conserva el mismo directorio en futuras actualizaciones.

```powershell
$env:OSRM_DATA_DIR = (Resolve-Path '.local/osrm/xalapa-coatepec-live').Path
$env:INCIDENT_ROUTING_BASE_URL = 'http://osrm:5000'
docker compose --profile routing up -d --no-deps osrm
docker compose --profile routing up -d --no-deps incident-service
```

El recorte vial verificado incluye las vías y restricciones de giro dentro del rectángulo sur 19.28, oeste −97.19, norte 19.68 y este −96.70. El margen incluye accesos de Xalapa y Coatepec. Conserva el extracto y `graph-provenance.json` para reproducir el resultado. [OpenStreetMap y ODbL](https://www.openstreetmap.org/copyright).

| Configuración .NET | Variable opcional de Compose | Valor predeterminado |
|---|---|---|
| `Routing:BaseUrl` | `INCIDENT_ROUTING_BASE_URL` | Vacío. Configura `http://osrm:5000` al habilitar el perfil |
| `Routing:MaxStops` | `INCIDENT_ROUTING_MAX_STOPS` | 20 órdenes, configurable entre 1 y 20 |
| `Routing:TimeoutSeconds` | `INCIDENT_ROUTING_TIMEOUT_SECONDS` | 8 segundos para el cálculo, configurable entre 1 y 30 |
| `Routing:MaxSnapMeters` | `INCIDENT_ROUTING_MAX_SNAP_METERS` | 100 metros, configurable entre 10 y 500 |
| `Routing:PrioritySecondsPerPoint` | `INCIDENT_ROUTING_PRIORITY_SECONDS_PER_POINT` | 4 segundos de preferencia por punto, configurable entre 0 y 60 |

### Método `work-order-routing-v1`

En cada visita se consideran las conexiones viales desde la posición actual. Con destino explícito, la siguiente parada también debe tener una conexión al destino. En una red dirigida, se favorece primero la parada que conserva acceso al mayor número de candidatas.

| Criterio | Preferencia siguiente |
|---|---|
| `efficient` | Menos segundos de desplazamiento por carretera y luego menos metros. En empate, nivel y puntuación de `municipal-v1` |
| `priority` | Nivel alto, medio, bajo y, por último, desconocido. Dentro del mismo nivel, el menor tiempo del tramo ajustado por la puntuación según `Routing:PrioritySecondsPerPoint`, seguido de distancia y puntuación |

Si persiste el empate, se prefiere una orden `InProgress` y luego el UUID en orden ascendente. Es una heurística reproducible para entradas y datos iguales. Los segundos de preferencia solo ordenan candidatas. Las métricas de salida provienen de Route. El perfil no usa tráfico en tiempo real, y la duración de ejecución del trabajo se devuelve como `null`.

### API

`POST /api/incidents/municipalities/{municipalityId}/routes/preview` requiere una sesión de Identity y el rol `municipal` en el municipio indicado. Las órdenes se buscan dentro de ese ámbito. Se admite un inicio y un destino opcional en WGS 84 dentro del rango vial de OSRM, una lista de UUID únicos y el criterio. La API no obtiene la posición del trabajador.

```json
{
  "start": { "latitude": 19.529, "longitude": -96.919 },
  "end": { "latitude": 19.531, "longitude": -96.918 },
  "orderIds": ["fde309ba-74c2-47ab-8e76-e43816880ab6"],
  "criterion": "priority"
}
```

Reemplaza el UUID del ejemplo por una orden existente del municipio. La respuesta incluye `status` (`complete` o `partial`), `stops` con UUID de orden e incidente, estado, coordenadas originales y ajustadas a la calle, nivel y puntuación, y `legs` con extremos, metros y segundos. También devuelve `totalDistanceMeters`, `travelDurationSeconds`, `workDurationSeconds`, `geometry` como `LineString` GeoJSON en orden longitud-latitud, `calculatedAt`, `criterion`, `methodologyVersion`, `priorityMethodologyVersion`, `routingProvider`, `warnings` y `excludedOrders`. Las exclusiones identifican coordenadas inválidas, puntos demasiado lejos de calles y órdenes sin conexión con el itinerario calculado. Si el orden de visitas final no puede trazarse, la API devuelve un error.

Fragmento de ejemplo para un recorrido parcial.

```json
{
  "status": "partial",
  "criterion": "priority",
  "methodologyVersion": "work-order-routing-v1",
  "priorityMethodologyVersion": "municipal-v1",
  "routingProvider": "osrm",
  "totalDistanceMeters": 1476.7,
  "travelDurationSeconds": 242.5,
  "workDurationSeconds": null,
  "excludedOrders": [
    { "orderId": "fde309ba-74c2-47ab-8e76-e43816880ab6", "reason": "off_network" }
  ]
}
```

| HTTP | Resultado |
|---|---|
| 200 | Recorrido sugerido. Con `partial`, revisa `excludedOrders` antes de utilizarlo |
| 400, 413, 415 | Coordenadas, UUID, criterio o cantidad inválidos, cuerpo superior a 8 KiB o tipo de contenido incorrecto |
| 401, 403 | Sesión ausente o inválida, o permiso municipal insuficiente |
| 404 | Alguna orden no está disponible en ese municipio |
| 422 | Órdenes de distintos trabajadores, estados no elegibles, salida o destino sin conexión o recorrido inviable |
| 502, 503, 504 | Respuesta incompatible de OSRM, proveedor o Identity indisponible, o tiempo agotado |

En pruebas usa una base `incident_db` aislada con sus migraciones y `INCIDENT_TEST_CONNECTION`. Las pruebas del endpoint usan respuestas controladas de Identity y se pueden ejecutar sin crear cuentas municipales. Para probar el proveedor con calles reales, construye un grafo temporal con [este recorte pequeño de OpenStreetMap en Xalapa](https://api.openstreetmap.org/api/0.6/map?bbox=-96.925,19.526,-96.913,19.535), inicia un OSRM aislado en loopback y configura `INCIDENT_TEST_OSRM_URL` con su URL. Ejecuta `dotnet test backend/services/incident-service/tests/UrbanGo.Incident.Tests -c Release`. El recorte de prueba cubre únicamente las calles del ejemplo y debe mantenerse separado del grafo que atiende ambos municipios.

## Itinerarios guardados y publicados

La vista previa acepta `fixedOrder: true` para recalcular respetando exactamente la secuencia de `orderIds`. Con ese modo, si un tramo es inviable, Incident devuelve `422` con el motivo `fixed_order_unreachable`. Las solicitudes anteriores conservan la optimización predeterminada. La respuesta incluye `workerId`, `fixedOrder` y un `saveToken` válido por 30 minutos y vinculado al actor municipal y a los datos calculados.

Las rutas municipales siguientes usan el prefijo `/api/incidents/municipalities/{municipalityId}/routes` y autorización municipal de Identity.

| Operación | Contrato |
|---|---|
| `GET /orders?workerId=…&offset=0&limit=20` | Órdenes activas del trabajador, ubicación, categoría, estado y prioridad si está disponible |
| `GET /address?query=…` | Autocompletado explícito con Geoapify. Sin `query` informa si la clave está configurada |
| `POST /` | Crea un borrador con `{ id, preview }`, donde `preview` es la respuesta firmada completa y `id` es un UUID generado una vez por borrador. Repite ambos al recuperar una respuesta perdida |
| `GET /` y `GET /{id}` | Lista paginada y detalle del municipio |
| `POST /{id}/publish` | Publica con `{ revision, acknowledgeExcluded, replacesId? }`. Con `replacesId` cancela el publicado anterior del mismo trabajador en la misma transacción |
| `POST /{id}/cancel` | Cancela con `{ revision }` |

El borrador almacena la vista previa de OSRM, sus métricas y órdenes en un documento JSONB validado por Incident. Guardar y publicar revalidan al trabajador y las órdenes. Una revisión obsoleta, órdenes cambiadas o publicación parcial sin confirmación devuelven `409`. Una vista previa alterada o caducada devuelve `422`. La migración incremental `20261208221541_AddRouteItineraries` incorpora solo `route_itineraries` y sus índices. La migración `20261209075949_PublicEvidenceConsent` añade el consentimiento desactivado por defecto y una restricción que impide autorizar videos o formatos no admitidos; no cambia ni publica los archivos existentes. Guardar, consultar, publicar y cancelar itinerarios conservan las asignaciones y los estados de las órdenes. La publicación y lectura de un itinerario guardado funcionan con OSRM desactivado.

El trabajador utiliza `GET /api/incidents/worker/municipalities/{municipalityId}/routes` y `GET /api/incidents/worker/municipalities/{municipalityId}/routes/{id}`. Solo recibe sus itinerarios publicados en ese municipio. El detalle lee los estados actuales de las órdenes y marca `needsReview` cuando la planificación quedó desactualizada. Si alguna orden incluida dejó de pertenecer al trabajador, devuelve `preview: null` y omite los estados y coordenadas, incluida la línea.

Antes de habilitar estas pantallas en el entorno habitual, aplica las migraciones de Incident y actualiza su imagen. Para calcular rutas activa el perfil OSRM con el grafo completo descrito anteriormente. La búsqueda opcional reutiliza el endpoint privado `/reverse` configurado por `ReverseGeocoding:Endpoint` para obtener el endpoint hermano `/search`. Comparte el límite y la caché con la búsqueda inversa. La selección manual del mapa y de coordenadas funciona sin geocodificación.

Las pruebas de itinerarios usan PostgreSQL aislado con la migración aplicada y `INCIDENT_TEST_CONNECTION`. Verifican firma, idempotencia, sustitución, cancelación, estados actuales y ocultación ante reasignación. El recálculo exacto se cubre en las pruebas del planificador. Usa `npm test` y `npm run build` desde `frontend` para las comprobaciones de interfaz y contratos.
### Operaciones de cuadrillas preparadas sin conexión

Los endpoints `POST /api/incidents/worker/municipalities/{municipalityId}/orders/{id}/start`, `/progress` y `/complete` admiten el encabezado opcional `Idempotency-Key` con un UUID. El cliente conserva la clave junto con la revisión y el cuerpo de la actividad. Los clientes existentes pueden seguir usando los endpoints sin el encabezado.

Incident verifica el municipio, el rol de trabajador y la asignación antes de buscar una actividad previa. El identificador de la actividad se deriva del UUID de la orden y la clave. La actividad, la revisión y los eventos que correspondan se guardan en la transacción habitual. Una repetición con los mismos datos devuelve HTTP 200 y la vista vigente de la orden. Una clave reutilizada con otros datos, una revisión obsoleta o una transición inválida devuelven HTTP 409. Una orden fuera del alcance del trabajador devuelve HTTP 404. El esquema de PostgreSQL permanece compatible con las migraciones existentes.

La lectura protegida del detalle del trabajador incorpora `problem`, con la descripción y la dirección registradas en el reporte inicial cuando existen, y `latestObservation`, con la última observación registrada. El detalle omite los identificadores de los ciudadanos y sus datos de cuenta.

La prueba de concurrencia, reenvío e integridad se ejecuta con `dotnet test backend/services/incident-service/tests/UrbanGo.Incident.Tests -c Release` y `INCIDENT_TEST_CONNECTION` apuntando a un PostgreSQL de pruebas. Verifica el historial y el ámbito de acceso en un esquema temporal.

### Reportes de personal

El administrador municipal consulta el directorio en `GET /api/incidents/municipalities/{municipalityId}/personnel-reports/workers` y el historial en `GET /api/incidents/municipalities/{municipalityId}/personnel-reports/{workerId}`. Ambos admiten `offset` y `limit` (máximo 100). El historial requiere `from` y `to` inclusivos en formato `yyyy-MM-dd`, con hora local de Ciudad de México, y acepta el `status` actual de la orden.

Una orden aparece si el empleado tuvo una asignación demostrable durante el periodo o registró una acción de trabajo o la foto de reparación conservada durante ese periodo. El estado, el avance y la evidencia corresponden a la orden al consultarla. La bitácora muestra las acciones del periodo, con su autor real, y la asignación histórica usa las revisiones que conservan el responsable. Las reasignaciones antiguas sin responsable, las membresías pasadas de cuadrillas y las fotos reemplazadas no se reconstruyen. Si el directorio autorizado carece del nombre de un actor histórico, el reporte usa su identificador. Las consultas son de solo lectura y no requieren migraciones.
