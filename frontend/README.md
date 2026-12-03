# Frontend de UrbanGo

UrbanGo utiliza React, TypeScript, Vite y MapLibre GL JS con la identidad visual Midnight Civic. El frontend usa los microservicios a través del API Gateway.

## Ejecución local

Desde la raíz del repositorio, ejecuta `docker compose up -d --build`. Abre [UrbanGo](http://localhost:5173), el [Gateway](http://localhost:8080/health) y [Mailpit](http://localhost:8025) para consultar el correo de desarrollo.

Para preparar Identity, Community y Notification en un entorno nuevo, ejecuta `powershell -File scripts/initialize-service-schemas.ps1` con .NET SDK 10 y `dotnet-ef` 10. El script puede repetirse sobre el mismo entorno. Geospatial usa su migración e importación territorial propias.

Con el Gateway ya iniciado también puedes ejecutar `npm ci` y `npm run dev` en `frontend`. Si Compose ocupa el puerto 5173, ejecuta `npm run dev -- --port 5174`.

| Variable | Predeterminado |
| --- | --- |
| `VITE_API_BASE_URL` | `/api`, en el mismo origen |
| `VITE_API_PROXY_TARGET` | `http://localhost:8080` fuera de Compose |
| `VITE_MAP_STYLE_URL` | OpenFreeMap Positron |
| `VITE_MAP_DARK_STYLE_URL` | OpenFreeMap Dark |

## Cuenta y portales

Crea una cuenta, abre en Mailpit el correo de verificación, introduce el código y vuelve a iniciar sesión. El mismo acceso sirve para los tres portales privados. Tras iniciar sesión, el frontend lee `/identity/me`. Identity decide a qué municipios y roles puede acceder la cuenta. Las rutas municipales y de cuadrilla también comprueban `/identity/municipalities/{id}/access` antes de mostrar un municipio. Un administrador puede asignar o revocar permisos de cuentas verificadas desde **Personal** en su municipio.

En una instalación nueva, la primera cuenta administradora requiere una asignación operativa previa. El registro público crea cuentas ciudadanas.

Los tokens de Identity se mantienen en memoria y se renuevan con el endpoint de refresco mientras la aplicación permanece abierta. Recargar la página completa exige iniciar sesión otra vez. La preferencia de tema claro u oscuro se guarda en el navegador.

## Funciones disponibles

- **Cuenta**. Registro, verificación por correo, inicio y cierre de sesión, recuperación, edición de perfil y cambio de contraseña.
- **Mapas**. Municipios activos y límites GeoJSON, incidentes por área visible y por radio, filtros y paginación por área, DBSCAN y zonas de concentración. El mapa municipal y las zonas críticas usan el municipio autorizado. Geospatial calcula las agrupaciones y entrega sus geometrías.
- **Sugerencias de categorías**. Disponibles desde el portal público y el primer paso de Crear reporte.
- **Notificaciones**. Bandeja paginada, filtro de no leídas, marcado individual y colectivo de elementos visibles, y preferencias de avisos. La bandeja municipal y de cuadrillas filtra las páginas por municipio.
- **Comunidad**. Los detalles consultan el resumen de Community por UUID y habilitan la confirmación según el resultado del servicio. El dashboard consulta el ranking del municipio autorizado.

## Funciones pendientes

Incident todavía debe publicar sus eventos y exponer la creación, el listado y el detalle de reportes. La ficha pública, Mis reportes, el asistente de creación, la revisión y deduplicación municipal, las estadísticas de reportes, las órdenes y su evidencia, la gestión de cuadrillas y la configuración operativa conservan sus pantallas. Presentan su disponibilidad sin ejecutar operaciones pendientes. Un resultado vacío de una API tiene su propio mensaje.

## Compilación

Desde `frontend`, ejecuta `npm exec tsc -- --noEmit` y `npm run build`. El build queda en `frontend/dist`. El servidor debe servir `index.html` en las rutas de React Router y encaminar `/api` al Gateway. El fondo del mapa usa WebGL2 y el proveedor [OpenFreeMap](https://openfreemap.org/quick_start/).
