# Plan de implementación incremental

0. [x] Scaffold: solución .NET, capas, Docker Compose, cinco servicios, YARP y React mínimo.
1. [ ] Identity: registro, verificación de correo, login/refresh JWT, roles municipales, permisos.
2. [ ] Geospatial: municipios reales, límites polígonos PostGIS, validación ST_Contains / ST_Covers y prueba espacial.
3. [ ] Incident: modelos `CitizenReport` y `Incident`, crear reporte, fotos MinIO, categoría sugerida, validación geográfica.
4. [ ] Event bus: RabbitMQ, Outbox, versionamiento de eventos, idempotencia y proyecciones.
5. [ ] Frontend: mapa MapLibre y flujo completo para crear y consultar reportes; agrupamiento visual.
6. [ ] Community: confirmación única por incidente, elegibilidad territorial y prioridad comunitaria.
7. [ ] Gestión municipal: trabajadores, cuadrillas, órdenes, estados y evidencias.
8. [ ] Geospatial avanzado: DBSCAN, hotspots, candidatos duplicados y vinculación en Incident.
9. [ ] Notification: eventos, bandeja de avisos, SMTP, reintentos y plantillas.
10. [ ] Pruebas de seguridad, contrato, desempeño y demostración integral.

La primera función usable de la base es una consulta de **sugerencias de categorías**. El resto son puntos de integración preparados, NO funcionalidades terminadas.
