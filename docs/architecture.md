# Arquitectura inicial — UrbanGo

## Límites DDD acordados

| Servicio | Propietario de | No es responsable de |
|---|---|---|
| Identity | Identidad, credenciales y roles por municipio | Cuadrillas, incidentes o notificaciones enviadas |
| Incident | Reportes, incidentes, categorías, órdenes, cuadrillas, evidencias, transiciones | Clustering, votos o entregas de email |
| Geospatial | Polígonos municipales, validación territorial, proyección espacial, DBSCAN y duplicados potenciales | Crear incidentes, fusionar reportes o decidir reparaciones |
| Community | Confirmaciones únicas, elegibilidad y puntuación comunitaria | Autorizar cierres de trabajo o definir el incidente principal |
| Notification | Preferencias, bandeja, email y estado de entrega | Autenticación o cambios de estado de incidentes |

**Reporte ≠ Incidente**: muchos reportes ciudadanos pueden respaldar un incidente operativo. Incident controla la vinculación y conserva evidencias y autores. Geospatial únicamente sugiere candidatos.

## Integración

- REST para una validación inmediata: Incident -> Geospatial (ubicación/marco municipal).
- RabbitMQ para sucesos después del commit: IncidentCreatedV1, IncidentStatusChangedV1, IncidentResolvedV1, IncidentPriorityChangedV1.
- Las declaraciones en `backend/shared/UrbanGo.Shared.Contracts` son contratos de integración versionados; no compartir entidades del dominio ni repositorios.
- Integraciones asíncronas previstas: Outbox por servicio emisor, consumidor idempotente y reintentos con cola de errores.
- Reglas y permisos se validan en los servicios aunque exista API Gateway.
- Persistencia separada: `identity_db`, `incident_db`, `geospatial_db`, `community_db`, `notification_db`.
- Un solo servidor PostgreSQL en desarrollo; no se permiten consultas SQL entre bases de servicios.
- Fotografías en MinIO, accesos temporales y validación de archivos pendientes.

## Estado de esta primera base

Se incluye **estructura compilable esperada**, Dockerfiles, un Gateway YARP, cinco APIs mínimas, contrato de eventos y el primer caso de uso técnico: sugerencia de categorías en Incident. La sugerencia NO selecciona ni crea reportes.

No se incluye aún autenticación real, JWT, migraciones de entidades, integración de RabbitMQ con los procesos, acceso a PostGIS, almacenamiento de imágenes ni mapa. Los endpoints `/health` son **liveness**, no readiness de bases de datos. Las variables de conexión ya están preparadas, pero los servicios todavía no abren conexiones.

## Decisiones de dominio ya tomadas

- Plataforma multi-municipio; un ciudadano puede reportar en cualquier municipio incorporado.
- Publicación de reporte después de validación técnica.
- Sugerencia de categoría por frases/sinónimos, con selección manual.
- Detención de duplicados candidatos con criterios por categoría/tiempo/espacio; revisión humana y preservación de cada reporte.
- DBSCAN en Geospatial para densidad, distinto de agrupamiento visual MapLibre.
- Prioridad comunitaria distinta de la prioridad operativa municipal.
- Cierre municipal con evidencia y autorización.

## Pendientes de definir antes de programar reglas de negocio completas

- Alta y habilitación de municipios y quién es administrador de plataforma.
- Política exacta de confirmación por municipio o área de residencia.
- Modelo de reglas de prioridad y reversión de confirmaciones.
- Reapertura, rechazo, cancelación, desasociación y conflictos de estado.
- Propiedad de reportes y política de edición/historial.
