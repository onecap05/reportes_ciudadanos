# Correcciones de experiencia municipal y de cuadrillas

Base: cb0e605 + C02A + C02A-UX-Personal. Esta entrega modifica la interfaz y las consultas existentes; no agrega permisos ni cambia datos de demostración. No sustituye la implementación funcional completa del documento de correcciones.

## Flujo de incorporación

1. Administración general: Municipios. Consultar cobertura e indicador activo. Si existe y está inactivo, habilitarlo. Si no existe, se necesita incorporar su cobertura oficial; no inventar geometría.
2. Administración general: Encargados municipales. Invitar a una cuenta verificada en el municipio activo; aceptar la invitación. Si hay una cuenta de administración general, usar esa cuenta. Si no existe, seguir el procedimiento autorizado en `scripts/bootstrap-system-admin.md`; no utilizar el bootstrap municipal anterior cuando ya existe administración general.
3. Encargado municipal: seleccionar el municipio activo autorizado. Personal: invitar trabajador, esperar aceptación, actualizar trabajadores, crear cuadrilla. El municipio ficticio anterior puede estar ausente del catálogo; en ese caso no se puede habilitar como si fuese un municipio real.
4. La creación de cuadrillas no equivale todavía a asignación de órdenes a ellas. No cambiar el estado o permiso de una cuenta para intentar evitar esta restricción.

## Trazabilidad del Word

- M01: estado territorial, selector y ayuda contextual; falta prueba de interfaz.
- M02: tarjetas con iconos, estado y navegación; falta prueba visual.
- M03: indicadores existentes, estilo de tarjetas; gráfica y agrupación por fecha local pendientes (se conserva UTC real).
- M04: etiqueta de personas que confirmaron; conteo real por probar, no equivale a autores.
- M05: título antes de folio, lista acotada, no repetir confirmaciones cero.
- M06/M11: ficha con reportes y galería autorizada, acceso al mapa, paso siguiente, fotos y video mediante descarga privada; pruebas de permisos y reproducción pendientes. No es evidencia de reparación.
- M07/M08: columnas corregidas, filtros reorganizados; filtros por fecha siguen UTC explícitamente.
- M09: marcadores de estado con leyenda, agrupación por ubicación redondeada a cinco decimales en página visible; clustering por zoom y cobertura de todas las páginas pendientes.
- M10: desglose de prioridad plegable, explicación original conserva semántica.
- M12: título, folio, trabajador, ubicación, última actualización y progreso de órdenes mediante consultas autorizadas; reasignación a equipos pendiente.
- M13: evita mostrar UUID y coordenadas principales, ayuda de selección; direcciones verificadas de ruta y soporte de equipos pendientes.
- M14: personal guiado; selección excluye trabajadores suspendidos. Confirmaciones y permisos siguen siendo los existentes.
- M15/M16: se retira Configuración del menú, redirección a cuenta; campana como entrada a notificaciones.
- M17: textos simplificados en pantallas tocadas; auditoría global pendiente.
- T01/T02/T03: escritorio adaptable, jornada y tarjetas de orden más claras. Prueba visual pendiente.
- T04/T09: detalle operativo con título, folio, dirección, cómo llegar, evidencia ciudadana; no añade evidencia de reparación ni cambia las reglas de avance.
- T05: se ocultan identificadores y advertencias extensas; direcciones de paradas pendientes.
- T06: número de cambios sin confirmar, acción de almacenamiento secundaria; persistencia original conservada.
- T07/T08: avisos municipales abren ficha municipal y los del trabajador buscan una orden propia por incidente y abren su detalle. No se agrega OrderId al evento: el vínculo exacto depende de la orden actualmente accesible. Pruebas reales pendientes.
- T10: conserva acciones de trabajo, sin cambios en las transiciones del backend.
- T11/T12/T13: foto final obligatoria, pertenencia operativa y foto offline pendientes.
- T14: historial existente, actor nominal y evidencias de ejecución pendientes.
- R-F01: CRUD de cuadrillas de C02A; asignación pendiente.
- R-F02/R-F03: compatibilidad de asignaciones, permisos de miembros, reasignación y auditoría pendientes.
- R-F04/R-F05/R-F06: evidencia final, rutas por equipos, historial de reparación pendientes.
- R-F07: etiqueta corregida; verificación integral de indicadores pendiente.

## Pruebas de aceptación agrupadas

Usar un entorno aislado para escrituras. No cambiar las órdenes ni los reportes de CIVICO-01. Mantener datos y volúmenes existentes.

- Verificar catálogo, municipio inexistente/inactivo/activo, selección autorizada, acceso sin rol de administración general, invitación, aceptación, reintento y refresco de personal. Crear/editar/suspender/reactivar cuadrilla con personal de prueba.
- En escritorio (1366 y 1920), tableta y teléfono: comprobar foco, teclado, zoom 200%, contraste, temas, navegación, leyendas, controles y estados vacíos.
- Revisar dashboard, filtros, tabla, ficha, galería de imagen y video, historial, orden y mapa. Contrastar datos y permisos con usuarios de otro municipio. El video operativo descarga un blob privado bajo demanda y no usa una URL pública; medir memoria y errores con tamaños reales.
- Abrir aviso de asignación como trabajador y confirmar que permanece en su portal, con retorno correcto y sin acceso ciudadano. Probar aviso sin orden disponible, aviso leído y campana.
- Planificar ruta existente, seleccionar origen/destino en mapa o GPS; buscar dirección solo si el servicio lo permite. Probar la copia offline y sincronización existente sin modificar datos de demostración.
- Ejecutar `npm run build` y `npm test` en el contenedor frontend. Ejecutar pruebas de integración existentes en aislamiento antes de declarar aceptación. Esta entrega solo tuvo análisis sintáctico local y dos pruebas unitarias de selección municipal, no build ni pruebas autenticadas.

## Referencias

- Nielsen, J., & Molich, R. (1990). Heuristic evaluation of user interfaces. CHI '90. https://doi.org/10.1145/97243.97281
- Nielsen, J. (1992). Finding usability problems through heuristic evaluation. CHI '92. https://doi.org/10.1145/142750.142834
- ISO 9241-110:2020, Ergonomics of human-system interaction — Part 110: Interaction principles. https://www.iso.org/standard/75258.html (norma, no evaluación de conformidad).
