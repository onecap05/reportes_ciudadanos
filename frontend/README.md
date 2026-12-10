# Frontend de UrbanGo

UrbanGo utiliza React, TypeScript, Vite y MapLibre GL JS con la identidad visual Midnight Civic. El frontend usa los microservicios a través del API Gateway.

## Ejecución local

Desde la raíz del repositorio, ejecuta `docker compose up -d --build`. Abre [UrbanGo](http://localhost:5173), el [Gateway](http://localhost:8080/health) y [Mailpit](http://localhost:8025) para consultar el correo de desarrollo. Compose compila el frontend dentro de su imagen y sirve la compilación de producción con Vite Preview, pensada para este entorno local. El proxy de `/api` mantiene Identity y la reproducción privada en el mismo origen. El frontend solo se debe actualizar después de comprobar que Incident ya expone los contratos correspondientes.

Para preparar Identity, Community y Notification en un entorno nuevo, ejecuta `powershell -File scripts/initialize-service-schemas.ps1` con .NET SDK 10 y `dotnet-ef` 10. El script puede repetirse sobre el mismo entorno. Geospatial usa su migración e importación territorial propias.

Con el Gateway ya iniciado también puedes ejecutar `npm ci` y `npm run dev` en `frontend` para trabajar con recarga en caliente. Si Compose ocupa el puerto 5173, utiliza `npm run dev -- --port 5174`. Después de cambiar código o variables `VITE_*` incorporadas al código del navegador, reconstruye la imagen local con `docker compose up -d --build --no-deps frontend`.

| Variable | Predeterminado |
| --- | --- |
| `VITE_API_BASE_URL` | `/api`, en el mismo origen |
| `VITE_API_PROXY_TARGET` | `http://localhost:8080` fuera de Compose |
| `VITE_MAP_STYLE_URL` | OpenFreeMap Positron |
| `VITE_MAP_DARK_STYLE_URL` | OpenFreeMap Dark |

## Cuenta y portales

Crea una cuenta, abre en Mailpit el correo de verificación, introduce el código y vuelve a iniciar sesión. El mismo acceso sirve para los tres portales privados. Tras iniciar sesión, el frontend lee `/identity/me`. Identity decide a qué municipios y roles puede acceder la cuenta. Las rutas municipales y de cuadrilla también comprueban `/identity/municipalities/{id}/access` antes de mostrar un municipio. Un administrador puede asignar o revocar permisos de cuentas verificadas desde **Personal** en su municipio.

En una instalación nueva, la primera cuenta administradora requiere una asignación operativa previa. El registro público crea cuentas ciudadanas.

Identity guarda la sesión persistente en una cookie HttpOnly. El frontend restaura la sesión al recargar mediante `/identity/browser/refresh` en el mismo origen y conserva el token de acceso en memoria. Las solicitudes privadas de Incident reutilizan el cliente autenticado de Identity. La preferencia de tema claro u oscuro se guarda en el navegador.

## Funciones disponibles

- **Cuenta**. Registro, verificación por correo, inicio y cierre de sesión, recuperación, edición de perfil y cambio de contraseña.
- **Mapas**. Municipios activos y límites GeoJSON, incidentes por área visible y por radio, filtros y paginación por área, DBSCAN y zonas de concentración. El mapa municipal y las zonas críticas usan el municipio autorizado. Geospatial calcula las agrupaciones y entrega sus geometrías.
- **Sugerencias de categorías**. Disponibles desde el portal público y el primer paso de Crear reporte.
- **Notificaciones**. Bandeja paginada, filtro de no leídas, marcado individual y colectivo de elementos visibles, y preferencias de avisos. La bandeja municipal y de cuadrillas filtra las páginas por municipio.
- **Comunidad**. Los detalles consultan el resumen de Community por UUID y habilitan la confirmación según el resultado del servicio. El dashboard consulta el ranking del municipio autorizado.
- **Crear reporte**. El asistente tiene cuatro pasos: Descripción, Ubicación, Evidencias y Revisión. Revisión muestra el punto, el municipio validado y los archivos adjuntos, con acceso para editar cada sección. El ciudadano decide si vincula el reporte a una coincidencia o registra un incidente nuevo. Incident devuelve el folio al guardar el reporte. Las evidencias se envían por multipart y solo se reintentan las pendientes en el mismo reporte. La confirmación completa aparece cuando también se han guardado todas las evidencias.
- **Seguimiento ciudadano**. Actividad reciente, Mis reportes paginado con filtro de folio y ficha privada con galería, mapa y dirección. El seguimiento reúne la fecha de alta y el estado actual. La participación se consulta por el UUID del incidente asociado.
- **Municipio**. Bandeja con filtros de estado, categoría, folio y fecha, reportes asociados, evidencias e historial. La revisión permite asignar a trabajadores habilitados en Identity, rechazar o cancelar con motivo y resolver una vez que la orden figure finalizada.
- **Cuadrillas**. Órdenes asignadas e historial, bitácora, fotos autorizadas, inicio, avance y finalización. Completar el trabajo deja el incidente pendiente de resolución municipal.

## Funciones pendientes

El historial de transiciones está disponible en la API municipal. El detalle privado ciudadano devuelve el estado actual y carece de un endpoint de historial. La carga de evidencias operativas de reparación y la gestión de integrantes de cuadrillas siguen pendientes de sus respectivos endpoints. Los tres portales privados muestran los metadatos de videos autorizados y conservan la visualización de fotografías. La ficha pública conserva la información comunitaria que permite la API.

### Evidencias multimedia

El formulario acepta hasta 3 fotos JPEG, PNG o WebP de 10 MiB y 2 videos MP4, WebM o MOV compatible de 100 MiB y 5 minutos cada uno. La evidencia es opcional. Los límites del navegador ayudan a elegir archivos y el servidor valida el contenido y la duración. En dispositivos que carecen del decodificador MOV se puede adjuntar el archivo aunque su vista previa no esté disponible.

La cámara necesita HTTPS o localhost y permiso explícito. La grabación también necesita micrófono y un formato de MediaRecorder compatible con Incident. Cuando la captura directa no está disponible, se puede elegir un archivo previamente grabado. El progreso refleja los bytes enviados cuando el navegador los informa. El almacenamiento se confirma únicamente tras la respuesta de Incident.

La ficha ciudadana reproduce los videos guardados con los controles nativos y solicitudes HTTP Range. React solicita primero una cookie temporal para la evidencia, y cada lectura vuelve a comprobar la sesión y la propiedad. El frontend y el Gateway necesitan compartir el mismo origen. Las galerías municipales y de cuadrillas siguen identificando los videos pendientes de integrar.

El buscador por folio filtra únicamente los reportes de la página cargada. El detalle ciudadano muestra el estado actual y la fecha de alta. El historial completo de transiciones requiere una ampliación futura de la API ciudadana.

### Ubicación del reporte

En **Ubicación del problema** puedes usar tu ubicación en HTTPS o localhost, tocar el mapa o arrastrar el marcador. La aplicación solo solicita permiso al pulsar el botón y muestra la precisión informada por el navegador. La sección **Coordenadas** permite aplicar un punto manualmente.

Incident valida el punto y, si tiene una instancia privada de Nominatim configurada, sugiere una dirección. Los campos ausentes se pueden completar a mano. Al cambiar de punto, las correcciones se conservan y los demás campos se actualizan con la nueva sugerencia. Si la consulta falla, se puede escribir la dirección. El municipio que recibe el reporte se determina por las coordenadas.

### Dictado por voz

El paso Descripción permite dictar el título y la descripción en español de México si el navegador ofrece reconocimiento de voz. El micrófono se activa únicamente mediante el botón Dictar. Los resultados definitivos se añaden al texto editable y los provisionales se muestran por separado. Puedes corregir lo dictado antes de enviar el reporte.

El servicio de voz del navegador puede procesar audio fuera del dispositivo. UrbanGo no captura ni conserva grabaciones de dictado. El texto dictado permanece en el borrador hasta que envías el reporte. Las sugerencias automáticas de categoría se conservan para descripciones escritas y para una nueva descripción después de vaciar el campo. Si dictas una descripción, elige su categoría directamente.

## Mapa municipal de prioridades

En **Zonas críticas** (`/municipio/zonas`) el personal con rol `municipal` puede alternar entre incidentes, agrupaciones DBSCAN, hotspots y una vista combinada de incidentes y hotspots. Los marcadores muestran la letra A, M o B junto al color de la prioridad operativa sugerida. Selecciona un marcador o usa **Localizar** en el ranking para ver los factores. **Ver incidente** abre la ficha municipal por UUID del incidente.

El ranking y sus marcadores comparten una página de hasta 20 incidentes. Incident ordena por puntuación descendente y aplica los filtros de categoría, estado activo y nivel antes de paginar. **Limpiar filtros** vuelve a la primera página y la vista combinada. **Actualizar** vuelve a consultar el ranking, el límite y las capas visitadas. La fecha que aparece en el encabezado corresponde al cálculo devuelto por Incident. El selector solo incluye los municipios autorizados por Identity y descarta la selección anterior al cambiar de municipio.

Con los umbrales predeterminados de `municipal-v1`, baja significa 0–29, media 30–54 y alta 55 puntos o más. Incident puede configurar los umbrales. El detalle muestra los puntos y la disponibilidad de cada factor. Los conteos de incidentes se refieren a la página actual. El conteo de zonas corresponde a todo el análisis público devuelto por Geospatial, incluso cuando hay más hotspots que geometrías entregadas.

El panel usa `GET /api/incidents/municipalities/{municipalityId}/incidents/priorities` con la sesión de Identity. Las capas contextuales usan el límite municipal, `/api/geo/clusters` y `/api/geo/hotspots` en GeoJSON. Estas capas mantienen las reglas públicas de visibilidad de Geospatial y analizan el municipio con su ventana predeterminada. Los filtros del ranking se aplican solo a sus incidentes y marcadores. Los hotspots públicos pueden diferir del análisis interno por UUID que Incident usa para asignar el factor geográfico. Si falta una fuente, el panel identifica la ausencia y conserva los resultados disponibles de las otras consultas.

El mapa requiere WebGL2. Si varios puntos coinciden, usa el zoom o el ranking para elegir el incidente. Como el cálculo se hace al consultar cada página, el orden puede variar si cambian los datos entre consultas. La prioridad sugerida no sustituye la evaluación municipal. En un Compose local con imágenes anteriores al motor de prioridades, reconstruye Incident y Geospatial con `docker compose up -d --build --no-deps incident-service geospatial-service`.

## Planificación de rutas y rutas de cuadrilla

En **Organizar recorridos** (`/municipio/rutas`), el personal municipal elige una cuadrilla o trabajador autorizado y selecciona hasta 20 órdenes activas. La lista está paginada y conserva la selección entre páginas. Elige **Salida** o **Destino opcional** y escribe al menos tres caracteres para buscar una calle, colonia o lugar. Al elegir una sugerencia se muestra la dirección y se centra el mapa en el marcador. También puedes elegir el punto directamente en el mapa, reutilizar una salida guardada o pulsar **Usar mi ubicación actual**.

Para habilitar la búsqueda escribe `GEOAPIFY_API_KEY=<clave>` en el `.env` local de la raíz. Desde la raíz ejecuta `docker compose up -d --build --no-deps incident-service frontend`. Incident usa la clave en el proxy municipal y envía a Geoapify el texto introducido en el buscador, con filtro México y sesgo Xalapa–Coatepec. Las coordenadas de reportes, del GPS y del mapa quedan en el flujo interno. Si el proveedor falla, puedes seguir marcando los puntos en el mapa. Incident comprueba la salida y el destino con Geospatial antes de pasar la solicitud a OSRM. [Geoapify Address Autocomplete](https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/)

Para comprobar la configuración con una cuenta municipal, selecciona Xalapa y busca **Parque Juárez, Xalapa**. Elige una sugerencia y confirma que aparece el marcador de salida. Cambia a **Destino opcional**, busca una segunda dirección del mismo municipio, selecciona una orden elegible y pulsa **Calcular ruta**. Repite la búsqueda con **Parque Miguel Hidalgo, Coatepec** desde una cuenta autorizada en Coatepec.

La **Ruta eficiente** favorece el tiempo de desplazamiento. La **Ruta prioritaria** también tiene en cuenta `municipal-v1`. La línea del mapa, las paradas, las distancias y los tiempos vienen de Incident y OSRM. Los botones **Subir parada** y **Bajar parada** piden un nuevo recorrido en esa secuencia y retiran las métricas anteriores mientras se calcula. Para reordenar un resultado parcial, excluye explícitamente de la selección las órdenes no alcanzables y calcula de nuevo.

**Guardar itinerario** crea un borrador. En **Itinerarios guardados** puedes consultarlo, publicarlo, cancelar el itinerario o sustituir otro publicado del mismo trabajador. Las rutas parciales requieren reconocer las órdenes excluidas antes de publicar. Si OSRM está indisponible, la selección y la lista de órdenes siguen disponibles y se puede reintentar.

El trabajador abre **Mi ruta de trabajo** (`/cuadrilla/ruta`) para ver sus itinerarios publicados, la próxima parada activa y los estados actuales. Desde una parada autorizada puede abrir el detalle o la navegación externa con las coordenadas del destino. Un trabajo completado o cancelado alerta que el itinerario necesita revisión. Si se pierde el acceso a una orden se oculta también la geometría del itinerario. Abrir la navegación no cambia el estado del trabajo. [Formato de enlaces de Google Maps](https://developers.google.com/maps/documentation/urls/get-started)

La interfaz requiere el esquema de itinerarios de Incident. Los tiempos son estimaciones de desplazamiento y no incluyen la ejecución del trabajo. La vista muestra la planificación guardada aunque OSRM esté fuera de servicio. [Configuración de OSRM y contratos de Incident](../backend/services/incident-service/README.md#itinerarios-guardados-y-publicados)

## Compilación

Desde `frontend`, ejecuta `npm exec tsc -- -b`, `npm run build` y `npm test`. Las pruebas de contratos usan respuestas controladas en el proceso de prueba y verifican rutas, sesión, claves idempotentes, multipart, binarios y errores. Pueden ejecutarse sin Docker ni secretos. El build queda en `frontend/dist`. El servidor debe servir `index.html` en las rutas de React Router y encaminar `/api` al Gateway. El fondo del mapa usa WebGL2 y OpenFreeMap. [Documentación de OpenFreeMap](https://openfreemap.org/quick_start/)

### Integración pendiente de ejecutar con el entorno coordinado

- En un navegador con el Gateway actualizado, verificar registro, correo de verificación, inicio de sesión y restauración tras recargar. Este flujo depende de la configuración vigente de Identity, SMTP y `MAIL_PROTECTION_KEY`.
- Con una cuenta ciudadana verificada, crear un reporte en un municipio activo, comprobar una ubicación fuera de cobertura, vincular una coincidencia elegida explícitamente y comprobar un reintento con la misma clave. Verificar folio, listado, detalle, fotografías y rechazo de lectura con otra cuenta. Requiere Incident, PostgreSQL, Geospatial y MinIO.
- Con cuentas de municipio y cuadrilla, verificar filtros, aislamiento entre municipios, asignación, inicio, actualización de avance, finalización y resolución. Verificar la recuperación de errores y los conflictos de revisión. Requiere el Gateway, Identity e Incident actualizados.
- Comprobar la proyección y los avisos tras las operaciones reales, con RabbitMQ, Geospatial, Community y Notification operativos. Revisar también navegación por teclado, foco del asistente, diálogos y mapa en escritorio y móvil, con tema claro y oscuro.
## PWA y reportes sin conexión

Ejecuta `npm ci`, `npm run build` y `npm run preview`. La PWA se registra en el build de producción y necesita HTTPS o localhost. Abre UrbanGo con conexión, inicia sesión con una cuenta verificada y espera a que el navegador termine de preparar la aplicación. Si el navegador ofrece instalación, usa **Instalar UrbanGo** en **Borradores y reportes pendientes** o el menú del navegador. En iPhone, usa **Añadir a pantalla de inicio** cuando Safari lo ofrezca.

Tras desplegar una actualización, guarda tu trabajo, cierra las pestañas y ventanas instaladas de UrbanGo y vuelve a abrir la misma dirección con conexión. El Service Worker nuevo se activa al salir los clientes de la versión anterior y retira las cachés estáticas anteriores. IndexedDB se conserva. Usa el mismo origen y puerto para acceder a los borradores existentes.

El formulario guarda los cambios en IndexedDB y confirma el guardado cuando termina la transacción. El catálogo de categorías forma parte del frontend. Sin conexión puedes utilizar las coordenadas ya guardadas, escribir otras o solicitar la ubicación del dispositivo. El mapa, la geocodificación, las sugerencias y la validación territorial dependen de la conexión. El Service Worker solo almacena el HTML y los recursos estáticos del build. Las APIs, las evidencias privadas y las teselas quedan fuera de la caché.

Puedes guardar hasta tres fotos de 10 MiB y dos videos de 100 MiB, de hasta cinco minutos, según la cuota disponible. Evidencias muestra el espacio total que ocupan los adjuntos. Si falla el guardado, los archivos nuevos siguen en la pestaña mientras permanezca abierta. Libera espacio o retira archivos y vuelve a seleccionarlos antes de enviar. Espera la confirmación de guardado antes de cerrar. El navegador puede eliminar almacenamiento local y los borradores no se transfieren a otro dispositivo.

**Guardar para después** conserva un reporte local. Al recuperar la conexión, vuelve al borrador, revisa la cobertura, las posibles coincidencias y la dirección, y pulsa **Enviar reporte**. Solo los envíos confirmados pueden reintentarse automáticamente. Incident vuelve a verificar territorio y cuenta. Los reintentos conservan el cuerpo y la clave de idempotencia. Tras recibir el folio, se guardan por separado los resultados de cada evidencia. Si falla una carga se reintentan las pendientes y se conserva el mismo reporte. Al completar el envío se retiran los archivos locales y queda el comprobante. Los reintentos requieren una página activa y sesión vigente. Background Sync, si está disponible, avisa a la página abierta. Puedes reintentar manualmente o volver a abrir UrbanGo.

Los borradores se separan por cuenta. Después de una sesión verificada, el navegador conserva solo el identificador de la cuenta para abrir su espacio local si Identity no responde. Esto permite editar borradores en el dispositivo, con acceso al servidor reservado a una sesión vigente. El cierre de sesión retira el acceso local; también puedes cerrar el espacio local sin conexión. Los borradores permanecen en el dispositivo hasta que los elimines. IndexedDB no contiene contraseñas ni tokens y UrbanGo no añade cifrado a sus datos locales. Evita guardar evidencias personales en equipos compartidos.

Chrome y Edge pueden ofrecer el diálogo de instalación y Background Sync; Safari, Android y el modo standalone pueden variar en cuota, captura multimedia y disponibilidad de geolocalización. El navegador puede perder conexión efectiva aunque indique que está en línea. Cuando esto ocurre, puedes guardar el borrador y reintentar tras restablecer el servicio.

Ejecuta `npm test` para verificar el manifiesto, el alcance de la caché y los contratos. Después del build, `node tests/pwa-browser.mjs` prueba en Chrome con la red deshabilitada, IndexedDB real y un servidor HTTP de pruebas para los errores de Incident. Define `CHROME_PATH` si Chrome está instalado en otra ruta. Para validar el flujo completo, usa Preview con el Gateway activo y una cuenta de prueba verificada. Abre el formulario con conexión, deshabilita la red en DevTools, adjunta una foto y un video, recarga, vuelve a conectar y envía. Comprueba el folio y ambas evidencias desde Mis reportes.

## Cuadrillas sin conexión

En el portal de cuadrillas, selecciona tu municipio y pulsa **Guardar mis trabajos para usar sin conexión**. La descarga requiere una cuenta verificada con rol vigente de trabajador. Incluye solo las órdenes activas propias y los itinerarios publicados que siguen autorizados. El límite de una descarga es de 250 órdenes y 50 itinerarios. La aplicación muestra la fecha de descarga y conserva la copia anterior si falla el almacenamiento. Usa una versión de Incident que ya acepte la clave de idempotencia de actividades antes de sincronizar desde el frontend.

Con la aplicación instalada o después de preparar el build en el navegador, vuelve a **Trabajos** o **Mi ruta** sin conexión. La lista de paradas muestra el orden de visita, las ubicaciones y los tiempos de desplazamiento guardados. Las teselas, las notificaciones y las fotografías privadas requieren conexión. Al consultar la copia se indica su antigüedad. El historial local incluye los trabajos descargados que llegaron a completarse o cancelarse mientras se procesaban cambios. Para consultar el historial completo, usa la vista en línea.

En el detalle de una orden, puedes preparar el inicio, registrar un avance u observación y preparar la finalización según su estado. **Cambios pendientes** muestra las operaciones y permite recuperar las pendientes después de cerrar el navegador. El estado proyectado indica qué cambios se guardaron en el dispositivo. El estado descargado solo se actualiza cuando se comprueba el resultado del servidor.

Con conexión y una sesión válida de la misma cuenta, pulsa **Sincronizar cambios**. El envío es secuencial por orden y usa un bloqueo entre pestañas. Si se pierde una respuesta, se reintenta con el mismo UUID y la misma revisión. Un cambio más reciente, una cancelación o una reasignación detienen las operaciones dependientes. Revisa la orden actual y descarta el cambio incompatible junto con los que dependían de él. Después puedes introducir una corrección sobre la revisión vigente. La sincronización comprueba si los itinerarios descargados fueron sustituidos. Descarga nuevamente para obtener el recorrido publicado vigente.

IndexedDB versión 2 incorpora almacenes independientes por cuenta y municipio para órdenes, itinerarios, actividades, cola y metadatos. El almacenamiento local puede ser eliminado por el navegador. Los datos de trabajo permanecen en el dispositivo hasta que elimines la copia local y UrbanGo no añade cifrado a esos datos. Si los permisos cambian durante la desconexión, la copia puede seguir disponible hasta detectar la revocación o eliminarla manualmente. Identity e Incident revalidan permisos antes de aceptar cambios. El Service Worker solo sirve recursos estáticos y la sincronización se ejecuta en la aplicación abierta.

Para reproducir las pruebas de navegador, ejecuta `npm run build` y `node tests/pwa-browser.mjs --worker`. La prueba usa Chrome e IndexedDB reales y un servidor HTTP de pruebas. Para verificar contra los servicios reales, utiliza un entorno aislado con un trabajador autorizado y órdenes de prueba. Descarga, deshabilita la red, prepara varios cambios y vuelve a conectarte para comprobar las revisiones y el historial.

## Administración general

El administrador general entra por el mismo formulario de Identity y usa `/admin`. El panel muestra el catálogo oficial y sus estados, la solicitud de incorporación territorial, los encargados y la auditoría. Los cambios sensibles piden confirmación. El selector aparece cuando la cuenta tiene más de un rol de personal. Las cuentas conservan el acceso a sus propias funciones ciudadanas.

Un ADMIN invita encargados para un municipio activo. El encargado entra a **Personal municipal** para invitar trabajadores de su ámbito. El destinatario abre el enlace, inicia sesión con el correo invitado ya verificado y confirma. Si aún no tiene cuenta, la registra y verifica mediante el flujo normal. La pantalla de invitaciones distingue la aceptación por SMTP, el fallo de envío y la aceptación por el destinatario.

Consulta el [procedimiento de aprovisionamiento y despliegue local](../scripts/bootstrap-system-admin.md). Para probar interfaz y API con usuarios aislados, compila primero con `npm run build` y ejecuta desde la raíz `powershell -File scripts/test-system-administration.ps1 -Browser`. La prueba usa límites oficiales de solo lectura del Compose local, servicios aislados, Mailpit y un perfil temporal de Chrome.
## Espacios de trabajo por rol

El acceso general abre el portal del rol disponible. Las cuentas con varios roles de personal pueden cambiar entre sus portales desde el selector. El menú ciudadano se presenta a cuentas sin roles de personal. El mapa público sigue disponible en `/mapa`.

El resumen de `/municipio` consulta `GET /api/incidents/municipalities/{municipalityId}/overview` con la sesión del encargado. Incident agrupa los conteos por estado, categoría y trabajador en PostgreSQL, y la evolución muestra los últimos 30 días en UTC. Publica la versión compatible de Incident junto con el frontend. El mapa operativo consulta la bandeja municipal paginada e incluye los estados internos. En Prioridades se mantienen el análisis DBSCAN y los hotspots.

Trabajadores y Personal comparten la administración existente. Las órdenes se asignan a personas. El portal de trabajo muestra su próxima parada publicada y conserva la descarga, consulta y sincronización sin conexión en una sección secundaria.
