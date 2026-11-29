# Frontend de UrbanGo

Aplicación de reportes ciudadanos con el diseño Midnight Civic. Vite, React, TypeScript, React Router, Inter, Lucide y MapLibre GL JS.

## Desarrollo local

Se recomienda Node.js 22.12 o posterior dentro de la serie 22, o Node 24. Desde la raíz del repositorio:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Abre http://localhost:5173. En macOS y Linux, usa `npm` en lugar de `npm.cmd`. Si ya tienes Docker ocupando ese puerto, usa `npm.cmd run dev -- --port 5174`.

El botón **Demostración** permite entrar a los portales ciudadano, municipal y de cuadrilla. También puedes crear un perfil de prueba desde Registro. Para entrar como el perfil ciudadano inicial, usa `ana@example.test` y cualquier cadena de al menos ocho caracteres. El simulador conserva el perfil, la sesión de demostración, el borrador y las operaciones en el navegador. Nunca guarda las contraseñas introducidas. Restablecer los datos de sitio en el navegador vuelve a cargar los ejemplos iniciales.

## Docker Compose

Desde la raíz:

```powershell
docker compose up -d --build
```

El frontend está en http://localhost:5173 y el Gateway en http://localhost:8080. Para reconstruir solo el frontend con los servicios ya activos:

```powershell
docker compose up -d --build --no-deps frontend
```

## Modo conectado

Copia `.env.example` a `.env.local` dentro de `frontend` y cambia `VITE_DATA_MODE=connected`, o configura la variable al arrancar:

```powershell
cd frontend
$env:VITE_DATA_MODE = 'connected'
npm.cmd run dev -- --port 5174
```

En Docker, configura `VITE_DATA_MODE=connected` en el `.env` de la raíz y recrea el frontend con el comando de Compose anterior. El mismo archivo permite personalizar el prefijo público de la API y las URLs de los mapas base. Abre `/categorias` para probar la consulta real en el primer paso del formulario. Las rutas privadas requieren autenticación y el Gateway aún carece de ese contrato. Los listados y detalles muestran el estado de disponibilidad de la API.

| Variable | Valor predeterminado | Uso |
| --- | --- | --- |
| `VITE_DATA_MODE` | `demo` | `demo` utiliza el adaptador local completo. `connected` utiliza el Gateway para las funciones que existen. |
| `VITE_API_BASE_URL` | `/api` | Prefijo de API. Para otro origen, el servidor debe autorizarlo con CORS o exponer el Gateway mediante un proxy del mismo origen. |
| `VITE_API_PROXY_TARGET` | `http://localhost:8080` | Destino del proxy de Vite en desarrollo y preview. Compose establece el destino interno. |
| `VITE_MAP_STYLE_URL` | OpenFreeMap Positron | URL de estilo MapLibre en claro. |
| `VITE_MAP_DARK_STYLE_URL` | OpenFreeMap Dark | URL de estilo MapLibre en oscuro. |

El mapa requiere WebGL2 y conexión al proveedor de teselas. La geolocalización está sujeta al permiso del navegador y requiere HTTPS o localhost. La búsqueda de ubicaciones de demostración reconoce las referencias locales incluidas en lugar de requerir un geocodificador. MapLibre agrupa los marcadores visualmente. Las zonas coloreadas representan polígonos dibujados a partir de centros y radios entregados como datos. La demostración incluye resultados ficticios para Xalapa y Coatepec. DBSCAN se ejecutará en el servicio geoespacial cuando exista un contrato HTTP.

## Integración disponible y pendientes

El cliente HTTP está en `src/services`. Las cinco familias del Gateway incluyen GET `/health` y GET `/info` bajo sus prefijos. La única operación de negocio disponible es **GET `/api/incidents/categories/suggestions?text=...`**, que devuelve `{ suggestions: [{ code, name, score, matchedTerms }] }`. En modo conectado el campo de descripción consulta esa ruta y presenta carga, resultados vacíos, errores y reintento.

Los modelos de pantalla de `src/types/civic.ts` y el adaptador `src/services/demo` sirven para probar las siguientes operaciones pendientes. La tabla indica capacidades, ya que el backend todavía no define sus rutas ni sus contratos HTTP.

| Prefijo existente | Capacidades pendientes |
| --- | --- |
| `/api/identity` | Registro, inicio y cierre de sesión reales, recuperación, perfil, roles, permisos y alcance municipal. |
| `/api/incidents` | Listado y detalle, creación de reportes y evidencia, revisión municipal, duplicados, prioridades, cuadrillas, personal operativo, órdenes, avances, reparación, validación de evidencia, configuración e indicadores. |
| `/api/geo` | Catálogo y límites municipales, geocodificación, consultas espaciales y resultados DBSCAN con geometrías. |
| `/api/community` | Confirmaciones por cuenta, historial y cálculo de prioridad comunitaria. |
| `/api/notifications` | Bandeja, estado de lectura, preferencias y envío de avisos o correos. |

En demostración se puede crear y buscar reportes, confirmar incidentes, revisar coincidencias, asignar órdenes, gestionar cuadrillas y personal, cargar evidencia, validar una reparación y consultar su cierre desde el portal ciudadano. Las fotografías se comprimen para almacenarlas localmente. La recuperación ilustra la solicitud sin enviar correos. Google OAuth requiere soporte de identidad.

## Compilación

```powershell
cd frontend
npm.cmd exec tsc -- --noEmit
npm.cmd run build
npm.cmd run preview
```

El build queda en `frontend/dist`. Un servidor estático debe devolver `index.html` en las rutas de React Router y encaminar `/api` al Gateway si se despliega en modo conectado. Estilos cartográficos y atribución en [OpenFreeMap](https://openfreemap.org/quick_start/).
