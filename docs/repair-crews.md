# Cuadrillas de reparación — C02, gestión de equipos

Este incremento agrega el catálogo persistente de equipos al servicio Incident. Identity conserva la autoridad sobre las cuentas y los permisos municipales. No hay uniones entre bases de datos.

- `GET /api/incidents/municipalities/{municipalityId}/crews`: lista de cuadrillas del municipio.
- `POST .../crews`: `{ "name": "Equipo de alumbrado", "leaderId": "UUID", "memberIds": ["UUID"], "revision": 0 }`.
- `PUT .../crews/{id}`: edición con la revisión vigente.
- `POST .../crews/{id}/state`: `{ "isActive": false, "revision": 1 }`.

Todas las rutas requieren un encargado municipal vigente. La creación, edición y reactivación consultan personal activo en Identity. El responsable debe pertenecer a la cuadrilla; no se permiten integrantes repetidos. Una persona puede pertenecer a varias cuadrillas del mismo municipio. Los nombres son únicos por municipio, sin distinguir mayúsculas. Se conserva la última revisión y el actor de creación/actualización; no se implementa todavía una bitácora completa de cambios de composición.

Migración incremental `20261209080000_AddRepairCrews`: crea únicamente `repair_crews` y `repair_crew_members`. No modifica órdenes, reportes o itinerarios existentes.

Pruebas: `dotnet test backend/services/incident-service/tests/UrbanGo.Incident.Tests --filter FullyQualifiedName~CrewTests`. La prueba PostgreSQL usa el mecanismo PostgresFact existente y un esquema aislado; sin su variable de entorno se omite. No ejecutar sobre datos de demostración para pruebas de escritura; utilizar un entorno aislado.

Pendiente del mismo bloque C02: asignar órdenes a cuadrillas sin duplicarlas, validar pertenencia vigente en las operaciones, mostrar el equipo en portal trabajador, auditar asignaciones y adaptar notificaciones. Rutas y evidencia final corresponden a los bloques siguientes. No se considera completa la gestión operativa hasta entonces.
