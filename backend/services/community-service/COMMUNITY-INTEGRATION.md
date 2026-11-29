# Community Service: primer bloque funcional

- Aplicar database/001-community.sql a community_db exclusivamente.
- Los endpoints reciben Bearer y consultan Identity /me; el ranking verifica el rol municipal actual via /municipalities/{id}/access.
- Confirmaciones: POST /api/community/incidents/{id}/confirmations (sin cuerpo). Respuestas 200, 401, 403 (propio), 404, 409 (cerrado/duplicado), 429.
- Resumen: GET /api/community/incidents/{id}/summary. Ranking: GET /api/community/municipalities/{id}/ranking (administrador municipal).
- Incident debe publicar IncidentCommunitySnapshotV1 a la cola durable urbango.community.incident-snapshots.v1 usando el exchange por defecto, con todos los autores, municipio inmutable, revision positiva creciente por incidente y estado explicito de si admite confirmaciones. Publicar al crear/cerrar/reabrir/vincular autores. Declarar la cola con durable=true, exclusive=false, autoDelete=false, sin argumentos extra. El contrato IncidentCreatedV1 anterior no incluye autores; no se usa para autorizar votos.
- Incident debe consumir IncidentCommunityPriorityChangedV1 de urbango.incident.community-priority.v1, deduplicar EventId y aceptar solo Revision superior a la ultima aplicada por incidente. La prioridad comunitaria no sustituye la operativa. La publicacion usa outbox y confirmaciones del broker; puede haber duplicados ante caidas. No compartir la cola de snapshots con Notification.
- El limite global provisional de confirmaciones es 120/min; reglas de prioridad: low 0-2, medium 3-7, high >=8.
- Pendientes: validar pertenencia territorial (no inferir residencia de GPS ni de municipio preferido), traslado/deduplicacion de votos cuando se fusionan incidentes distintos, metricas/abuso avanzado, pruebas de concurrencia y despliegue, integracion real con Incident y frontend. Hasta resolver territorio, este bloque es para desarrollo local, no habilitar votacion en produccion.
