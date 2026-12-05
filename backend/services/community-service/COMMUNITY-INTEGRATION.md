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
