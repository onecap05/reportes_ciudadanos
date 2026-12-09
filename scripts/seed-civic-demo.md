# Lotes cívicos DEMO

El generador usa el Gateway del Docker Compose local y los contratos actuales. Crea 30 reportes y sus incidentes, 15 en Xalapa y 15 en Coatepec. Los títulos contienen la etiqueta `[DEMO <lote> <caso>]`. Seis reportes incluyen una tarjeta gráfica marcada DEMO en el bucket privado de Incident. Los puntos se validan contra los límites oficiales con Geospatial. El generador deja vacía la dirección postal.

Con todos los permisos disponibles, cada municipio tendrá tres incidentes en cada uno de los estados Pending, InReview, Assigned, InProgress y Resolved. El flujo de Incident creará las nueve órdenes correspondientes y registrará las transiciones del historial. Habrá hasta dos itinerarios por municipio, uno publicado y otro en borrador, y órdenes activas fuera de ambos. OSRM puede excluir puntos sin conexión vial. El script deja pendientes esas rutas. Las confirmaciones de dos incidentes abiertos por municipio requieren una cuenta ciudadana adicional. El generador usa las credenciales suministradas y las APIs aplican las restricciones vigentes.

Las marcas de tiempo proceden de las operaciones reales. Para revisar distinta antigüedad, ejecuta lotes autorizados en días distintos o deja madurar el lote. Los niveles de prioridad dependen de los umbrales, antigüedad, confirmaciones y concentración real. La distribución alta, media y baja puede variar. Los clústeres y los hotspots dependen de las proyecciones y de los filtros consultados. La geometría de rutas proviene de OSRM.

## Ejecutar

Requiere PowerShell 5.1 o posterior, Node.js 22 o posterior y el Docker Compose de este repositorio, con Gateway en `127.0.0.1:8080`. El diagnóstico comprueba servicio, entorno, alcance de los actores proporcionados y los 30 puntos. Usa una consulta POST de Geospatial que valida coordenadas sin persistirlas. El modo de diagnóstico funciona sin sesión y también admite actores para comprobar el alcance.

```powershell
.\scripts\seed-civic-demo.ps1 -Batch CIVICO-01
node --test scripts/test-seed-civic-demo.mjs
```

Cuando exista autorización expresa, inicia sesión con cuentas dedicadas. Usa el access token **vigente** que Identity devuelve a la sesión autenticada, consultado localmente en Network de las herramientas del navegador. Pégalo solo en la solicitud oculta de PowerShell. Conserva el token dentro del equipo y fuera de comandos, documentación y capturas. El token del autor debe pertenecer a un ciudadano verificado sin roles de personal. Si quieres registrar confirmaciones, usa otro ciudadano verificado. El token de un administrador general queda fuera del generador.

```powershell
$demoActors = 'citizen','xalapaManager','xalapaWorker'
.\scripts\seed-civic-demo.ps1 -Batch CIVICO-01 -Actors $demoActors
.\scripts\seed-civic-demo.ps1 -Batch CIVICO-01 -Actors $demoActors -Apply
```

El segundo comando con `-Apply` muestra el plan y pide escribir `APLICAR CIVICO-01`. Si hay cuentas dedicadas y autorizadas, agrega `community`, `coatepecManager` y `coatepecWorker` a la lista de actores. En un municipio con encargado pero sin trabajador, el script puede avanzar a InReview. El acceso ADMIN queda disponible mediante la cuenta dedicada aprovisionada independientemente.

Al recuperar una ejecución interrumpida, conserva el identificador de lote, el inventario y las cuentas dedicadas. Solicita tokens vigentes si expiraron. Incident deduplica la creación de reportes y las actividades de trabajo mediante claves deterministas. El script consulta evidencias, órdenes e itinerarios existentes antes de repetir operaciones y usa las revisiones que devuelve el servidor. El inventario local `secrets/local-demo/<lote>.json` registra las cuentas por UUID, folios, identificadores de reportes, incidentes, órdenes, archivos, itinerarios y último estado observado. Git ignora el directorio. Si un cierre abrupto deja el archivo `.lock`, quítalo únicamente tras comprobar que el proceso ya terminó. Conserva el inventario para reintentar y para retirar el lote.

## Comprobar el lote

1. Entra como ciudadano, abre **Mis reportes** y busca un folio del inventario. Comprueba el título DEMO, la evidencia y el estado. El script relee desde MinIO las imágenes que adjunta.
2. Entra como encargado del municipio. Comprueba el Dashboard, la bandeja, el mapa municipal y el mapa de prioridades. Compara las recomendaciones reales con los identificadores y los estados del inventario. El resumen del script cuenta los niveles devueltos para el lote.
3. Consulta DBSCAN y hotspots. El resumen presenta métricas de las capas para el municipio. El mapa público solo debe reflejar los incidentes Assigned, InProgress y Resolved del lote. El script espera brevemente a que se proyecten esos estados. Si faltan, compara los UUID y revisa Outbox, RabbitMQ y el consumidor Geospatial.
4. Comprueba Órdenes y Rutas como encargado. Abre el itinerario publicado en `/cuadrilla/ruta` como trabajador y comprueba que el borrador continúa fuera de esa vista. Consulta órdenes activas y terminadas. La planificación depende del perfil OSRM con el grafo local.
5. Si se proporcionó un segundo ciudadano, revisa sus confirmaciones en Community. Consulta la bandeja interna de Notification con cada cuenta dedicada. El lote usa notificaciones de aplicación de Incident. Quedan fuera el registro, las invitaciones y el envío SMTP.

## Retirar exclusivamente un lote

1. Solicita autorización expresa y exporta una copia del inventario. Identifica el lote por UUID de cada recurso, municipio, autor de prueba y prefijo de título. Rechaza coincidencias ambiguas y revisa que las órdenes e itinerarios estén vinculados exclusivamente a incidentes del lote.
2. Si el objetivo es retirar el trabajo operativo, cancela los itinerarios del inventario desde Rutas y aplica únicamente las transiciones de Incident permitidas para los registros elegibles. Verifica la proyección después de esas transiciones. Los historiales permanecen para auditoría.
3. Los contratos actuales carecen de una purga integral de reportes. Una eliminación física requiere un cambio administrativo independiente y autorizado. Antes de ejecutarlo, respalda y valida la restauración. Ensaya la lista explícita de UUID en una copia aislada y verifica referencias en Incident, Community, Geospatial, Notification y los objetos exactos de MinIO. Detén el procedimiento si aparecen referencias ajenas al lote. Una coincidencia de título por sí sola es insuficiente.

El generador carece de una opción de borrado.
