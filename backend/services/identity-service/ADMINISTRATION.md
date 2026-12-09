# Administración de UrbanGo

Identity conserva la autoridad sobre las cuentas y asignaciones. `system_admin` se almacena en `system_administrators` y se verifica en cada solicitud administrativa junto con la sesión y el estado de la cuenta. `municipal` y `worker` siguen en `municipal_role_assignments`, acotados por UUID municipal. Las suspensiones retiran en el acto el rol de `/me` y `/municipalities/{id}/access`. Incident ya consulta esta autorización al operar y sincronizar. El registro público conserva su flujo ciudadano.

## Contratos a través del Gateway

| Método y ruta bajo `/api/identity` | Autoridad y efecto |
| --- | --- |
| `GET /admin/access`, `/admin/dashboard` | ADMIN. Autoriza y consulta totales del catálogo y asignaciones. |
| `GET /admin/municipalities` | ADMIN. Devuelve el catálogo de Geospatial y solicitudes sin cobertura incorporada. |
| `POST /admin/municipalities/requests` | ADMIN. Registra una clave INEGI de cinco dígitos pendiente de revisión cartográfica. |
| `PUT /admin/municipalities/{id}/active` | ADMIN. Recibe `{ "active": true }`. Geospatial revalida la sesión y exige una geometría válida para habilitar. |
| `GET /admin/managers` | ADMIN. Filtra por municipio y nombre, con `offset` y páginas de 50. |
| `POST /admin/managers/{userId}/municipalities/{municipalityId}` | ADMIN. Acciones `suspend`, `resume`, `revoke` y `transfer` con `destination`. |
| `GET /admin/audit` | ADMIN. Filtros `action`, `municipalityId` y `offset`. |
| `GET` y `POST /admin/invitations` | ADMIN. Lista e invita a encargados mediante `email` y `municipalityId`. |
| `GET` y `POST /municipalities/{municipalityId}/invitations` | Encargado activo del municipio. Lista e invita trabajadores mediante `email`. |
| `POST {colección}/invitations/{id}/resend`, `DELETE {colección}/invitations/{id}` | Mismo ámbito de la colección. Rota el enlace o lo revoca. |
| `POST /invitations/accept` | Cuenta con sesión verificada. Usa `id` y `token` del enlace y exige el mismo correo. |
| `GET /municipalities/{municipalityId}/staff`, `POST /municipalities/{municipalityId}/workers/{userId}` | Encargado del municipio. Lista trabajadores y ejecuta `suspend`, `resume` o `revoke`. |

Las API de listado de encargados, auditoría e invitaciones devuelven hasta 51 filas para que el cliente pueda detectar si existe una página siguiente de 50. Las rutas de asignación directa por correo se sustituyeron por invitaciones. Cuando exista personal, incorpora y activa al encargado sustituto antes de retirar al último encargado vigente.

## Integración

Geospatial conserva los límites y los UUID existentes. Identity registra las solicitudes administrativas de incorporación. El operador cartográfico importa cartografía validada mediante el comando existente de Geospatial y después el ADMIN puede habilitar la recepción de reportes. La desactivación preserva las referencias y el historial operativo. La API interna de activación queda bloqueada en YARP y consulta Identity a través de la red de servicios.

Las invitaciones caducan en 48 horas, se almacenan como hash SHA-256 de un token aleatorio de 256 bits y se consumen dentro de la transacción que crea la asignación. El enlace lleva el token en el fragmento de URL. Identity envía por la red privada una solicitud cifrada con `MailProtection:Key` y un propósito exclusivo para invitaciones. Notification confirma la aceptación por SMTP o devuelve fallo. Una desconexión durante la entrega puede dejar el envío por confirmar. Si se reenvía, el enlace anterior queda invalidado. Los intentos de aceptación devuelven un mensaje común cuando la cuenta, el enlace o el ámbito ya no son elegibles.

La auditoría registra el actor, ámbito, recurso, fecha, acción, resultado y correlación de las operaciones. La activación territorial guarda primero la intención y después el resultado remoto. Un resultado pendiente tras una interrupción requiere consultar el estado actual de Geospatial antes de repetir la operación.

Las migraciones de Identity **SystemAdministration**, **MunicipalAdministration** y **PersonnelInvitations** son incrementales. Las asignaciones previas conservan su estado activo. Consulta el [bootstrap local y el procedimiento de despliegue](../../../scripts/bootstrap-system-admin.md).
