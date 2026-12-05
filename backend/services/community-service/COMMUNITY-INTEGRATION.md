# Community Service: primer bloque funcional

- Aplicar database/001-community.sql a community_db exclusivamente.
- Los endpoints reciben Bearer y consultan Identity /me; el ranking verifica el rol municipal actual via /municipalities/{id}/access.
- Confirmaciones: POST /api/community/incidents/{id}/confirmations (sin cuerpo). Respuestas 200, 401, 403 (propio), 404, 409 (cerrado/duplicado), 429.
- Resumen: GET /api/community/incidents/{id}/summary. Ranking: GET /api/community/municipalities/{id}/ranking (administrador municipal).
- Incident debe publicar IncidentCommunitySnapshotV1 a la cola durable urbango.community.incident-snapshots.v1 usando el exchange por defecto, con todos los autores, municipio inmutable, revision positiva creciente por incidente y estado explicito de si admite confirmaciones. Publicar al crear/cerrar/reabrir/vincular autores. Declarar la cola con durable=true, exclusive=false, autoDelete=false, sin argumentos extra. El contrato IncidentCreatedV1 anterior no incluye autores; no se usa para autorizar votos.
- Incident debe consumir IncidentCommunityPriorityChangedV1 de urbango.incident.community-priority.v1, deduplicar EventId y aceptar solo Revision superior a la ultima aplicada por incidente. La prioridad comunitaria no sustituye la operativa. La publicacion usa outbox y confirmaciones del broker; puede haber duplicados ante caidas. No compartir la cola de snapshots con Notification.
- El limite global provisional de confirmaciones es 120/min; reglas de prioridad: low 0-2, medium 3-7, high >=8.
- Pendientes: validar pertenencia territorial (no inferir residencia de GPS ni de municipio preferido), traslado/deduplicacion de votos cuando se fusionan incidentes distintos, metricas/abuso avanzado, pruebas de concurrencia y despliegue, integracion real con Incident y frontend. Hasta resolver territorio, este bloque es para desarrollo local, no habilitar votacion en produccion.

## Sprint 2: metricas de participacion (COM-05, primera parte)

`GET /api/community/municipalities/{municipalityId}/metrics?days=30` requiere Bearer y rol `municipal` vigente para ese municipio. `days` admite 1–90; por defecto 30. Sin sesion: 401; sin permiso: 403; periodo fuera de rango: 400.

`from`, `through` son fechas UTC inclusivas; `daily` incluye todos los dias, incluso sin confirmaciones. `confirmations` cuenta votos actualmente validos emitidos en ese periodo (incluidos los incidentes cerrados); `participants` cuenta ciudadanos distintos. `openIncidents` y `closedIncidents` son el estado actual de las proyecciones, no conteos historicos del periodo. Si se elimina un voto por convertirse su usuario en autor, deja de aparecer en estas metricas. No se exponen identidades ni se consulta otra base de datos. Sin cambios de esquema ni de contratos RabbitMQ.

Prueba: `powershell -ExecutionPolicy Bypass -File .\scripts\test-community-metrics.ps1`. Requiere una cuenta municipal verificada y Compose activo. No crea ni borra datos. La deteccion de abuso, auditoria historica y validacion territorial siguen pendientes.

## Sprint 2: revision de actividad inusual (COM-05, segunda parte)

Aplicar `database/002-community-abuse.sql` a `community_db` antes de iniciar Community actualizado. Es idempotente; no cambia votos ni las tablas de otros servicios.

- Limite provisional: 20 intentos por cuenta y minuto UTC fijo para incidentes conocidos, incluyendo intentos propios, repetidos o cerrados. A partir del siguiente intento devuelve 429 y Retry-After: 60. Se mantiene el limite global anterior de 120/min. Los 404 y las solicitudes rechazadas antes de autenticacion no se registran en esta auditoria.
- Bloqueo transaccional por cuenta e incidente, compartido entre replicas; el registro y el voto/outbox se confirman juntos. No modifica las reglas de prioridad ni invalida votos por sospecha.
- Alertas: tres duplicados o tres intentos propios de la misma cuenta en el mismo incidente/minuto, limite alcanzado, o diez confirmaciones validas de una cuenta en el mismo municipio/minuto. Umbrales provisionales para ajustar con el equipo; no son prueba de fraude. Un intento rechazado no cuenta como voto.
- GET `/api/community/municipalities/{id}/alerts?days=7`: rol municipal vigente en ese municipio, periodo movil 1–30 dias, 100 alertas recientes y `hasMore`. Agrupadas por minuto, motivo e incidente (actividad rapida: municipio). No expone identidad, correo, IP ni token. Los UUID de incidentes se muestran solo en el detalle de referencia. Retencion automatica de intentos: 30 dias, limpieza cada hora. No hay reconstruccion historica de intentos anteriores a la migracion.
- Prueba local: `powershell -ExecutionPolicy Bypass -File .\scripts\test-community-abuse.ps1`. Requiere dos cuentas verificadas, una administradora del municipio ficticio de pruebas y RabbitMQ local. Crea y cierra un incidente ficticio; conserva los registros como evidencia, no usar en produccion.
- Pendientes: integracion real con Incident, fusiones de incidentes, regla territorial, pruebas de concurrencia de multiples replicas y ajuste de los umbrales. No se agregan sanciones automaticas.
