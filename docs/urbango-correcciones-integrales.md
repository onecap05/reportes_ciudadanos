# Correcciones integrales — portal municipal y cuadrillas

Base: cb0e605. Parche acumulativo de los cinco anteriores y la integración nueva.

## Alcance y decisiones

- M01–M17 y T01–T14: conservar las correcciones de navegación y presentación previas; incorporar asignación y reasignación, fotografía privada, consulta de cuadrillas, historial y planificación por equipo. La aceptación visual y accesibilidad siguen pendientes.
- R-F01–R-F03: equipos reales, asignaciones individuales compatibles, pertenencia vigente y revisión optimista, reasignación sin reiniciar el avance. El historial guarda el actor y la asignación de cada actividad nueva. Los cambios de equipos se registran desde esta migración, no retroactivamente.
- R-F04/T11/T13: fotografía real antes de completar una reparación nueva. La cola offline conserva la foto y solicita su carga antes de enviar el cierre; el municipio confirma la resolución después de revisar el trabajo. Las órdenes históricas cerradas sin fotografía se conservan y se identifican como tales.
- R-F05: el itinerario de una cuadrilla se entrega al responsable; los integrantes pueden atender las órdenes autorizadas. La pertenencia no sustituye el permiso vigente de trabajador.
- R-F06/R-F07: historial, fotos y métricas existentes; faltan pruebas de extremo a extremo y contraste de indicadores con los datos reales. No se inventan nombres ni ubicaciones ausentes.

## Verificación pendiente

Compilar frontend y backend, aplicar las migraciones sobre respaldo, comprobar permisos cruzados y revocados, concurrencia y reintentos, descarga de fotos, cambios offline, rutas y notificaciones por rol. Revisar las pantallas de escritorio/móvil y temas claro/oscuro según los criterios del Word. No ejecutar el generador DEMO sobre los datos existentes para probar el parche. Las nuevas pruebas de integración requieren un entorno aislado.

La foto se vincula a una revisión de orden. Si se cambia el avance o la asignación antes del cierre, se requiere evidencia para la nueva revisión. No se ha implementado una política automática de limpieza de objetos huérfanos de MinIO. El responsable de una cuadrilla se identifica por nombre cuando el personal está disponible en la consulta municipal; en la vista de trabajador se distingue la pertenencia y si el propio usuario es responsable. El historial no reconstruye eventos anteriores a la migración.
