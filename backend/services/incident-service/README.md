# Incident Service

La fase 1 establece el agregado de incidentes y su persistencia en PostgreSQL. La API sigue exponiendo salud, información y sugerencias de categorías a través de `/api/incidents`. El registro de reportes por HTTP permanece pendiente.

## Arquitectura

| Capa | Responsabilidad |
| --- | --- |
| Domain | Agregado `Incident`, entidades `Report` e `IncidentStatusHistory`, catálogo de categorías y validaciones básicas. |
| Application | Contrato `IIncidentRepository` y sugerencias de categorías. |
| Infrastructure | `IncidentDbContext`, configuraciones EF Core, repositorio y migraciones con Npgsql. |
| Api | Rutas HTTP existentes, inyección de dependencias y comando administrativo `migrate`. |

## Modelo de PostgreSQL

| Tabla | Campos principales | Integridad e índices |
| --- | --- | --- |
| `incidents` | UUID, municipio, categoría, coordenadas WGS 84, estado, fechas UTC y revisión `bigint`. | Clave primaria UUID. Restricciones de catálogo, estado, rangos, revisión positiva y fechas. Índices por municipio, estado, categoría y fecha. |
| `reports` | UUID, folio, ciudadano, incidente, título, descripción y fecha UTC. | Folio único. FK a `incidents`. Índices por ciudadano y fecha, e incidente y fecha. |
| `incident_status_history` | UUID, incidente, estado anterior y nuevo, actor opcional, fecha UTC y observación opcional. | FK a `incidents`. Restricción de estados válidos y distintos. Índices por incidente y fecha, y actor y fecha. |

Un incidente puede reunir varios reportes. Cada reporte conserva sus UUID, autor, folio y texto original. Las FK locales restringen el borrado de un incidente con reportes o historial. Los UUID de ciudadanos, actores y municipios son referencias externas. La validación de sus referencias queda a cargo del flujo de aplicación futuro. Las tablas carecen de datos personales de Identity y de fotografías, que se almacenarán en MinIO.

Los estados se almacenan con los nombres `Pending`, `InReview`, `Assigned`, `InProgress`, `Resolved`, `Rejected` y `Cancelled`. Un incidente nuevo inicia en `Pending` con revisión 1. Al asociar un reporte, la revisión sube en una unidad y la fecha de actualización conserva la más reciente. EF Core usa la revisión como token de concurrencia para impedir que se pierdan actualizaciones. El historial representa cambios, y las transiciones autorizadas se definirán en la fase municipal.

El catálogo incluye `pothole`, `street-lighting`, `water-leak`, `power-outage`, `waste` y `other`. Las sugerencias mantienen su conjunto de términos y su comportamiento. Las coordenadas aceptan latitudes de −90 a 90 y longitudes de −180 a 180. El dominio normaliza las fechas a UTC.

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

EF Core registra `InitialIncidentCore` en `__EFMigrationsHistory`. Una segunda ejecución aplica solo las migraciones que sigan pendientes.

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

## Fases siguientes

| Fase | Trabajo pendiente |
| --- | --- |
| 2 | Registro autenticado de reportes, folio y validación territorial con Geospatial. |
| 3 | Evidencia en MinIO y detección de duplicados para vincular reportes. |
| 4 | Gestión municipal, permisos, transiciones y escritura del historial. |
| 5 | Asignaciones, órdenes de trabajo, evidencia de reparación y cierre. |
| 6 | Outbox y publicación a RabbitMQ, integración con Geospatial, Community y Notification, y pruebas de flujo completo. |

Las futuras integraciones seguirán los contratos ya definidos por [Geospatial](../geospatial-service/INCIDENT-INTEGRATION.md), [Community](../community-service/COMMUNITY-INTEGRATION.md) y [Notification](../notification-service/NOTIFICATION-INTEGRATION.md).
