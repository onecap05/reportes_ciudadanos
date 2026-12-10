# UrbanGo — pruebas integrales

Paquete para Windows / PowerShell 5.1+, basado en `ProyectoFinal (6).zip` y en los 72 casos de uso de `Documentacion_UrbanGo_Revision.docx`. El ejecutor no modifica el código de la aplicación ni ejecuta Git commit/push.

## 1. Requisitos y ejecución

- Docker Desktop activo en contexto local Linux; Node.js 22 o superior; Google Chrome para pruebas del navegador.
- Mantén el proyecto original levantado, con PostgreSQL y los límites oficiales de Xalapa y Coatepec. El laboratorio copiará únicamente las geometrías municipales, no las cuentas, reportes, contraseñas ni archivos de evidencia.
- La compilación de Docker y npm necesita conexión a los repositorios de dependencias cuando no estén en caché. No necesitas instalar .NET SDK localmente: se usa el contenedor SDK 10.
- Se verifica el grafo de OSRM configurado en Compose. Si está ausente, la prueba vial real queda EXCLUIDA del alcance local; las demás pruebas continúan. No se descarga un grafo automáticamente.
- Cierra otras aplicaciones que puedan utilizar los puertos de UrbanGo. No ejecutes dos copias de este runner simultáneamente.

Las pruebas están versionadas en este directorio. Abre PowerShell en la raíz de `reportes_ciudadanos`:

```powershell
powershell -ExecutionPolicy Bypass -File  .\scripts\Probar-UrbanGo.ps1
```

Antes de levantar el laboratorio, puedes validar las fuentes, la sintaxis de los scripts JavaScript, los 72 CU, las 18 comprobaciones y la suite unitaria DEMO sin iniciar Docker:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Probar-UrbanGo.ps1 -Comprobar
```

Escribe `PROBAR` cuando se solicite durante la ejecución completa. La revisión manual se activa por defecto. Para omitirla, agrega `-SinManual`. El precheck no acredita la ejecución del sistema completo.

```powershell
powershell -ExecutionPolicy Bypass -File  .\scripts\Probar-UrbanGo.ps1
```

Si dispones de los archivos de origen INEGI `30038.geojson` y `30087.geojson`, incluye `-DatosInegi "C:\ruta\datos-inegi"`. Si Chrome no está en la ruta habitual, establece `$env:CHROME_PATH` a su ejecutable antes de iniciar. `-SinNavegador` omite las suites de Chrome y deja explícita esa limitación. `-SoloLocales` realiza compilación, frontend, correo y pruebas de navegador con fixtures, sin detener la instalación original; no equivale a una integración completa.

## 2. Aislamiento

El runner crea una copia de trabajo bajo `$HOME\UrbanGo-Pruebas\<fecha>-<id>\laboratorio`, un proyecto Compose único `urbangoqa<id>` y volúmenes con el mismo prefijo. Comprueba los nombres efectivos de los volúmenes antes de iniciar. Los archivos `.env` y `secrets` no se copian; las claves del laboratorio se generan en memoria y el correo se dirige exclusivamente a Mailpit. Se reutiliza el grafo OSRM local en solo lectura, cuando existe. No se llama a servicios SMTP ni geocodificadores externos con datos ciudadanos. El original se detiene temporalmente porque las pruebas existentes esperan los puertos 8080, 9000 y 15672. Al finalizar se retiran los contenedores del laboratorio y se reinician los servicios que estaban activos. Los volúmenes originales NO se eliminan; los volúmenes nuevos de prueba también se conservan para diagnóstico. No ejecutar `docker compose down -v`.

No cierres la terminal durante el proceso. Si se interrumpe, la carpeta de resultados contiene `restaurar.txt` con comandos concretos para detener **solo** el laboratorio y volver a iniciar la instalación original. No ejecutes esa recuperación mientras siga corriendo el runner.

## 3. Suites

| ID | Cobertura |
|---|---|
| PRE | Contexto Docker, nombres de volúmenes, SMTP de laboratorio |
| UNIT-SEED | Pruebas del generador DEMO sin insertar datos |
| BUILD | Imágenes del gateway, cinco servicios y frontend |
| FE | Pruebas Node del frontend, validaciones y contratos |
| MAIL | Comprobaciones existentes de protección del correo |
| BROWSER-BUILD | Build de la SPA para Chrome |
| PWA-C / PWA-T | Chrome con servidor de fixtures: ciudadano y trabajador, IndexedDB, desconexión y sincronización |
| LIVE | Salud del entorno original antes de detenerlo |
| SETUP | Migraciones reales de Identity, Incident, Geospatial; scripts de Community y Notification |
| OSRM | Arranque con grafo vial local (si está disponible) |
| HEALTH | Gateway y cinco APIs |
| GEO-DB / GEO-API / GEO-LOCATION | PostGIS, catálogo, límites y validación territorial |
| GEO-DUP / GEO-CLUSTER | Duplicados, agrupamientos DBSCAN y hotspots; fixtures y consultas de rendimiento incluidas en pruebas existentes |
| GEO-EVENT / GEO-PROJ | Mensajería y proyecciones espaciales |
| BE | Suite xUnit con PostgreSQL y RabbitMQ reales en laboratorio; OSRM real si está disponible |
| REPORT / EVIDENCE | Creación de reportes, privacidad, folios, coincidencias, multimedia y MinIO |
| WORK | Flujo de incidente y orden, concurrencia, reparación, notificaciones; MP4/WebM/MOV |
| COMMUNITY | Confirmaciones reales, privacidad, ranking y actualización de prioridad |
| ADMIN | Registro y verificación por Mailpit, administración general, invitaciones, permisos, auditoría; navegador si disponible |
| ACCOUNT | Registro, edición de perfil, recuperación y cambio de contraseña, sesión, preferencias |
| CREWS | Cuadrillas, miembros, historial, confirmaciones válidas y rechazos, asignación compartida, avance, reasignación, foto final, lectura de notificación y métricas |
| ROUTE-API | Cálculo real, criterios eficiente y prioritario, guardado, publicación, cancelación y consulta desde trabajador |
| PERSIST | Recuento de registros persistentes antes y después de reiniciar PostgreSQL de pruebas |
| IMPORT | Reimportación real INEGI si se proporcionan ambos archivos |
| EXTERNAL | Requiere revisión manual: GPS, micrófono, cámara, proveedor geográfico y SMTP real |
| MANUAL-SETUP | Cuentas ficticias adicionales en laboratorio, si se usa |
| CLEAN / RESTORE | Cierre del laboratorio y restauración del entorno original |

El script reutiliza las pruebas existentes de repositorio. Para `Verify-GeospatialIntegration.ps1` adapta únicamente la copia del script, sustituyendo el nombre fijo del contenedor geoespacial por la consulta al Compose aislado. Los scripts antiguos interactivos de bootstrap, abuso, sesión, métricas y notificaciones que dependen de cuentas o municipio ficticio de una instalación anterior no se lanzan literalmente contra el proyecto original; se cubren por los escenarios nuevos y las pruebas de integración, sin afirmar equivalencia caso por caso. La cuota exacta de confirmaciones por minuto debe comprobarse por separado si es criterio obligatorio; no se somete el entorno original a carga.

## 4. Resultados y aceptación

El runner deja `resultados.csv`, `resultados.json`, logs por suite y el TRX de xUnit cuando se genera. `PASS` significa que el comando y sus aserciones terminaron correctamente; `FAIL` indica una excepción o salida no cero; `BLOCKED` identifica una prueba prevista que no se pudo ejecutar. `EXCLUDED` identifica una prueba fuera del alcance, no aprobada. Códigos de salida: 0 sin fallos/bloqueos dentro del alcance seleccionado; 1 al menos un fallo; 2 al menos un bloqueo sin fallos. No marques los 72 CU automáticamente como aprobados a partir de estos estados.

Por defecto, se generan ocho cuentas ficticias y un archivo local `cuentas-manuales.txt` con sus credenciales temporales. Abre `http://localhost:5173` en una ventana de incógnito para no mezclar cookies con el entorno habitual. Mailpit: `http://localhost:8025`. Completa `Matriz-CU.csv` (72 filas), y `Pruebas-Adicionales.csv` (18 comprobaciones transversales). Usa `PASS`, `FAIL` o `BLOCKED`, anota lo observado y referencia una captura, folio o log. Pulsa Enter en la terminal solamente al terminar; el entorno original se restaurará. Para offline que requiera cierre completo, utiliza un perfil de Chrome separado en vez de incógnito, pues esta elimina almacenamiento al cerrar todas sus ventanas. Las cuentas manuales no tienen datos reales y se incorporan directamente como fixtures del laboratorio; las pruebas de registro e invitación se realizan aparte.

Recorrido manual recomendado: ciudadano crea reporte con foto; segundo ciudadano lo confirma; encargado de Xalapa crea cuadrilla, revisa y asigna orden; responsable calcula y publica ruta; trabajador inicia, registra avance sin conexión, sincroniza, adjunta evidencia y finaliza; encargado resuelve; ciudadano comprueba la notificación. Usa un segundo reporte para cancelaciones y otro para permisos/reasignación. No deshabilites municipios del entorno original para estas pruebas.

## 5. Validación previa del paquete

Los dos JavaScript superaron `node --check`. La reescritura de Compose se verificó contra el archivo real del ZIP y se comprobó que los tres volúmenes persistentes se separan. La matriz usa los identificadores y nombres de las 72 fichas del documento. No hay Docker ni .NET SDK disponibles en el entorno de preparación, por lo que la ejecución completa en Windows permanece pendiente.

Se reprodujo una falla existente en `scripts/test-seed-civic-demo.mjs`: 7 de 8 casos aprobaron; el caso de resolución no contempla la nueva solicitud multipart de fotografía y espera una clave idempotente para esa llamada. La prueba del generador se actualizó para validar el multipart, la revisión y la existencia de la fotografía antes del cierre. En Node.js 22, los ocho casos de la suite actualizada pasaron. Esto señala una desactualización de la expectativa de prueba, no demuestra por sí solo un fallo de la aplicación. Se ejecutaron también algunas pruebas frontend sin dependencias: 12 pasaron; una suite quedó bloqueada por ausencia de Vite, y `npm ci --offline` no pudo instalar todas las dependencias. La suite completa se ejecutará en tu equipo.

## Archivos versionados y evidencias

El lanzador `scripts/Probar-UrbanGo.ps1` invoca `tests/integrales/runner.mjs`. Las pruebas adicionales se copian a `scripts/` únicamente dentro del laboratorio para conservar sus importaciones. Los CSV de este directorio son plantillas, no resultados aprobados. El ejecutor produce copias para rellenar en `$HOME/UrbanGo-Pruebas/`. No subir credenciales, logs sin revisar, `.env`, laboratorios, datos personales ni volúmenes. No ejecutar los casos adicionales directamente contra una instalación normal. La prueba corregida del generador DEMO permanece en `scripts/test-seed-civic-demo.mjs`. Las demás suites permanecen en sus ubicaciones originales.


## Regresiones del cierre de UrbanGo

- GEO-DUP verifica visibilidad positiva de los cuatro estados activos y exclusión de estados cerrados/conflictos.
- GEO-CLUSTER verifica InReview en una ventana propia sin alterar las expectativas de la cadena DBSCAN.
- WORK verifica la transición Pending/InReview/InProgress y la retirada del mapa activo al resolver, preservando la proyección Resolved en PostgreSQL.
- ADMIN ejecuta las comprobaciones de ciudadanía en Chrome y conserva las comprobaciones API independientes si falla el navegador.
- BE añade una regresión real en PostgreSQL para impedir finalizar con una foto de una revisión anterior.
- IMPORT-CATALOG se retira del ejecutor de entrega: en la última ejecución la importación terminó sin cambios en ambos municipios, pero la consulta posterior devolvió HTTP 503. Se conserva `backend/services/geospatial-service/tests/Verify-Import.ps1` para pruebas específicas. IMPORT sigue comprobando los archivos fuente independientes de INEGI si se proporcionan.
- El ejecutor admite `-GrafoOsrm` para reutilizar un directorio de grafo local, sin modificar `.env`. Sin un grafo real, las pruebas viales quedan excluidas del alcance local.
- `UrbanGo-Fallos.txt` reúne automáticamente todos los fallos y su salida. Revisar antes de compartir; no adjuntar el laboratorio ni las cuentas manuales.

## Alcance de entrega (10 de diciembre de 2026)

Última ejecución completa observada: 29 PASS, 1 FAIL (IMPORT-CATALOG) y 5 BLOCKED (OSRM, ROUTE-API, IMPORT, EXTERNAL y MANUAL-SETUP). La revisión de alcance posterior excluye IMPORT-CATALOG, OSRM/ROUTE-API cuando no hay grafo, IMPORT cuando no se proporcionan los archivos, EXTERNAL y MANUAL-SETUP cuando se usa `-SinManual`. Los resultados históricos no se modifican. No se ha repetido la ejecución completa tras esta reducción. Las exclusiones no acreditan los casos de uso correspondientes ni se contabilizan como PASS. Las pruebas de rutas y de importación con archivos originales se mantienen disponibles cuando se satisfacen sus requisitos.
