# Integración de Incident con Geospatial

Geospatial valida ubicaciones, conserva una proyección espacial asíncrona y ofrece sugerencias de duplicados. Incident conserva la autoridad sobre la creación de reportes, los cambios de estado y la decisión de vincular reportes. El productor de eventos y estas llamadas desde Incident quedan pendientes. UrbanGo consume las rutas geográficas desde el mapa público y desde el portal municipal con el municipio autorizado por Identity.

## Validación antes de aceptar el reporte

Envía `POST /api/geo/locations/validate` a través del Gateway o `POST http://geospatial-service:8080/locations/validate` desde Compose. Usa JSON con `latitude` y `longitude` numéricas en WGS 84. La respuesta aceptada contiene `valid: true`, `reason` y `municipality` con `id`, `name`, `stateCode` y `municipalityCode`. Guarda el UUID retornado como `MunicipalityId` del incidente. La validación devuelve la clave compuesta de Xalapa como `municipalityCode: "30087"`. El listado, el detalle y los límites municipales usan los componentes `stateCode: "30"` y `municipalityCode: "087"`.

| HTTP | Resultado | Decisión para Incident |
| --- | --- | --- |
| 200 | `valid: true`, `inside` | Continúa con el municipio devuelto. |
| 200 | `valid: true`, `boundary` | Continúa con la única asignación. Conserva el motivo si el flujo necesita mostrar que el punto está en el límite. |
| 200 | `valid: false`, `inactive_municipality` o `outside_coverage` | Impide la creación. Informa el motivo o solicita otra ubicación. |
| 409 | `ambiguous_territory`, con `matchType` `boundary` o `interior` | Impide la creación automática. Solicita revisión o corrección de la ubicación. |
| 400 | Cuerpo o coordenadas inválidos | Impide la creación e indica qué datos corregir. |
| 500, 503, timeout o error de red | La ubicación quedó sin validar | Impide confirmar el reporte hasta validar. Reintenta fallos transitorios con espera acotada y cancelación. |

La geometría usa `ST_Covers` para incluir fronteras y `ST_Contains` para priorizar interiores. La actividad del municipio se evalúa después de determinar una asignación inequívoca.

## Publicación de la proyección

Usa el exchange directo durable `urbango.incidents.v1` y las claves siguientes. Publica el JSON del evento directamente en el cuerpo AMQP con `ContentType=application/json`, entrega persistente, `mandatory=true` y confirmación del broker. Registra el evento en un outbox transaccional de Incident y conserva su `EventId` al reintentar. Confirma la disponibilidad de la topología antes de drenar el outbox. Geospatial declara y consume su cola quorum durable `urbango.geospatial.incidents.v1` y su cola `urbango.geospatial.incidents.v1.dead`.

| Contrato compartido | Clave | Campos adicionales a los comunes |
| --- | --- | --- |
| `IncidentCreatedV1` | `incident.created.v1` | `categoryCode`, `latitude`, `longitude`. |
| `IncidentStatusChangedV1` | `incident.status-changed.v1` | `previousStatus`, `newStatus`. |
| `IncidentResolvedV1` | `incident.resolved.v1` | La recepción equivale a `Resolved`. |

Los campos comunes son `eventId` como UUID único por evento, `incidentId` como UUID estable, `municipalityId` como UUID devuelto por la validación territorial y `occurredAt` como timestamp ISO 8601 de la operación de negocio. Usa UTC. La ubicación, categoría y fecha de creación son inmutables para la proyección actual. Los estados aceptados son `Pending`, `InReview`, `Assigned`, `InProgress`, `Resolved`, `Rejected` y `Cancelled`.

En este ejemplo la ubicación y el UUID municipal corresponden al entorno local con Xalapa importado. Los UUID de incidente y eventos son ilustrativos. Obtén los datos reales de la validación y de las transacciones de Incident al publicar.

~~~json
{"eventId":"d1a628a0-6a5b-41f6-aedb-a41f11c5bfff","incidentId":"91f28f6d-44d2-4c4b-894f-12db0145eb31","municipalityId":"758e8050-dd8a-4d87-b831-8a690b2cbe8c","occurredAt":"2026-12-02T18:30:00Z","categoryCode":"pothole","latitude":19.53,"longitude":-96.92}
~~~

~~~json
{"eventId":"08c11a40-8bcd-4229-bf23-82dac19c5e41","incidentId":"91f28f6d-44d2-4c4b-894f-12db0145eb31","municipalityId":"758e8050-dd8a-4d87-b831-8a690b2cbe8c","occurredAt":"2026-12-02T18:35:00Z","previousStatus":"Pending","newStatus":"Assigned"}
~~~

~~~json
{"eventId":"02c3ae37-2e20-4671-8ee3-2708497969e5","incidentId":"91f28f6d-44d2-4c4b-894f-12db0145eb31","municipalityId":"758e8050-dd8a-4d87-b831-8a690b2cbe8c","occurredAt":"2026-12-04T15:00:00Z"}
~~~

### Orden y recuperación

Publica primero la creación y después los cambios en orden de negocio. Un cambio que llega primero se guarda en el inbox y se aplica cuando aparece la creación válida. Para un incidente y municipio, gana el mayor `occurredAt` igual o posterior a la creación. En PostgreSQL la comparación tiene precisión de microsegundos. Un empate entre estados distintos oculta la proyección hasta que llegue un estado más reciente inequívoco. `previousStatus` se valida, pero no demuestra el orden real de las operaciones.

El consumidor serializa cambios por incidente y confirma la entrega después del commit de la proyección y el inbox. Un reenvío equivalente conserva el resultado. Un `EventId` reutilizado con otra categoría o coordenadas de creación se rechaza. El tamaño máximo aceptado para el cuerpo es 16 KiB. Los errores transitorios tienen hasta cuatro intentos por entrega. Los mensajes inválidos o agotados van a la cola de descarte y requieren revisión operativa antes de volver a publicarlos. El trabajador se reconecta después de interrupciones y RabbitMQ conserva las entregas sin confirmar.

Los contratos V1 carecen de revisión monotónica. Los relojes del emisor pueden producir un orden diferente del orden de negocio. Una versión futura debería publicar una revisión creciente por incidente y una decisión explícita de visibilidad. Mantén separados `IncidentCommunitySnapshotV1` con revisiones y autores, `IncidentCommunityPriorityChangedV1` con prioridades y las solicitudes de Notification. Geospatial no consume esos contratos ni `IncidentPriorityChangedV1`.

Compose usa `RabbitMq__Host`, `RabbitMq__Username` y `RabbitMq__Password`. Las opciones `RabbitMq__IncidentExchange` y `RabbitMq__GeospatialQueue` permiten aislar las pruebas. El broker del stack local usa una credencial compartida. Fuera de desarrollo asigna credenciales y permisos mínimos por servicio para que solo el productor autorizado escriba en el exchange.

## Duplicados internos

Envía `POST http://geospatial-service:8080/internal/duplicates/candidates` con `X-UrbanGo-Geospatial-Token` y JSON con `latitude`, `longitude`, `municipalityId`, `categoryCode` y `referenceTime`. Puedes indicar `excludeIncidentId` y `limit` de 1 a 25. Configura la credencial de desarrollo con `GEOSPATIAL_INTERNAL_TOKEN` en el entorno de Compose o en el `.env` local ignorado. Nunca incluyas ese valor en el navegador, archivos versionados ni logging.

Una respuesta 200 contiene `candidates` con `incidentId`, `distanceMeters`, `categoryCode`, `status`, `score`, `confidence` y `reasons`. Puede incluir candidatos `Pending` o `InReview`. La respuesta carece de datos personales. Las reglas por categoría, los umbrales y los códigos HTTP están en el [README](README.md#fase-4--posibles-incidentes-duplicados). Una credencial ausente o inválida devuelve 401. La ruta pública equivalente queda bloqueada por YARP y el encabezado se retira del resto de las solicitudes públicas.

Una lista vacía significa que la proyección actual no produjo candidatos. Ante un retraso de sincronización o un fallo temporal, permite reintentar o revisar más adelante. La deduplicación definitiva y cualquier vínculo de negocio corresponden a Incident.

## Contrato de datos para React y MapLibre

El frontend usa el Gateway bajo `/api/geo`. Las geometrías GeoJSON son WGS 84, en orden **longitud, latitud**. Las coordenadas en JSON ordinario usan nombres explícitos. Las rutas públicas excluyen proyecciones de municipios inactivos, estados ambiguos y todo estado fuera de `Assigned`, `InProgress` y `Resolved`.

| Ruta GET | Datos disponibles para la interfaz |
| --- | --- |
| `/municipalities` y `/municipalities/{id}` | Lista y detalle con UUID, nombre, claves INEGI y `isActive`. La lista devuelve activos por defecto y acepta `includeInactive=true`. |
| `/municipalities/{id}/boundary` | `Feature` con UUID como `id`, geometría `MultiPolygon` y propiedades municipales. |
| `/incidents/nearby` | `items` y `nextCursor`. Cada fila trae UUID, categoría, municipio, estado, coordenadas y `distanceMeters`. Con `format=geojson` devuelve `FeatureCollection` de `Point`. |
| `/incidents/in-bounds` | Consulta por `south,west,north,east`. Usa `nextCursor` como `after` con el mismo ámbito y filtros. `format=geojson` conserva el cursor en la raíz. Si el mapa cruza el antimeridiano, divide la consulta. |
| `/clusters` | `parameters`, `metrics`, `clusters` e `isolatedIncidentIds`. En GeoJSON entrega una `FeatureCollection` con polígonos y métricas de cada agrupación. |
| `/hotspots` | `parameters`, `metrics` y `hotspots`, o `FeatureCollection` de polígonos. Cada zona añade su nivel y categoría predominante. |

Una colección sin resultados es válida. Usa los UUID municipales o de incidente para identificar entidades. Los IDs DBSCAN cambian según la consulta y no sirven como identificadores persistentes. La huella de cada agrupación representa un área analítica que puede cruzar el límite municipal. `/health` mide el proceso y `/ready` el acceso a PostgreSQL/PostGIS y sus tablas. Para verificar la sincronización se comprueba aparte la conexión del consumidor de RabbitMQ.

El mapa identifica los puntos por `incidentId`, muestra los estados públicos y dibuja las geometrías entregadas por Geospatial. Para mostrar un folio u otros detalles del reporte, obtén esos campos de Incident cuando su contrato esté disponible.

## Verificación local

Ejecuta las pruebas [desde la raíz del repositorio](README.md#fase-6--verificación-final), en secuencia. La prueba integral usa eventos sintéticos en una cola aislada, consulta el Gateway habitual y verifica la API interna desde la red de Compose. Reinicia Geospatial y limpia los datos creados al terminar.

## Concentración para la priorización municipal

Incident consulta `GET /internal/priority/concentration` por la red privada de servicios. La operación requiere la misma cabecera `X-UrbanGo-Geospatial-Token` que la búsqueda de duplicados. El Gateway excluye la ruta del acceso público.

La consulta admite `municipalityId`, `from`, `to`, `epsMeters`, `minPoints`, `categoryCode` y `status` con los mismos formatos y límites de `/clusters`. El conjunto interno se limita a `Pending`, `InReview`, `Assigned` e `InProgress` y excluye conflictos de proyección. Usa una sola ejecución del análisis DBSCAN y clasifica la concentración con la misma política de `/hotspots`. Por grupo devuelve `clusterId`, `incidentCount`, sus `incidentIds` exactos y `level` (`none`, `low`, `medium` o `high`). Los UUID aislados se entregan por separado en `isolatedIncidentIds`.

Una respuesta vacía es válida cuando no hay puntos proyectados para esa consulta. La ruta devuelve `401` sin credencial interna válida, `404` si el municipio no está disponible y `422` cuando el conjunto supera 3,000 puntos. Se aplica el período semiabierto `[from, to)`. Los contratos públicos de clusters y hotspots mantienen sus estados de visibilidad y no exponen las listas de miembros por cluster.
