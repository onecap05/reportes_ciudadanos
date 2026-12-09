# Flujo guiado de administración y atención municipal

Base: cb0e605 + C02A + UX-Personal + revisión UX general (incluida la corrección del espacio final de SystemAdmin). No modifica PostgreSQL ni los permisos del backend. Se mantienen los contratos de Identity, Incident y Geospatial.

## Cambios

- Inicio del administrador: búsqueda por nombre, selección del municipio, botón de habilitación inmediato y comprobación del encargado. Se conserva la selección al recargar los datos de habilitación. La invitación queda preseleccionada para ese municipio.
- Un municipio asignado sin cobertura o inactivo muestra una pantalla de bloqueo con la acción adecuada al rol; no muestra menús que no se pueden usar. Los datos históricos no se borran. Esta decisión limita temporalmente el acceso a las pantallas de gestión de ese municipio desde el frontend; la API no cambia.
- Acceso a administración general: si la cuenta no tiene permiso, se muestra el tipo de cuenta necesario y una acción para cambiar de sesión. El script local reutiliza el bootstrap oficial y exige la confirmación original; no crea ni concede un administrador automáticamente.
- Inicio municipal orientado a tareas, nombres de navegación comunes, incorporación de trabajadores en orden, estados vacíos de órdenes con enlace a la acción siguiente.
- Mapa operativo: lista de problemas seleccionable, mapa, ficha con ubicación, estado y acción; agrupaciones en el mismo punto seleccionables; resultados del mapa limitados a la página actual y explícitamente etiquetados. Prioridades abre por defecto la vista de problemas, con capas espaciales opcionales.
- Portal del trabajador: acceso principal a su próxima reparación disponible y eliminación de identificadores visibles innecesarios en la copia local.

## Verificación

Compilar el frontend. Actualizar las imágenes de Geospatial y Gateway si aún están en la versión previa al PR #3. El flujo de habilitación requiere el endpoint de activación interna en Geospatial. No se requiere una migración nueva para este parche.

Recorrido esperado: administración general > elegir municipio > habilitar > invitar encargado > aceptar invitación con correo verificado > panel municipal > invitar personal > aceptar > formar equipo. No utilizar registros CIVICO-01 para pruebas de escritura.

## Límites de esta entrega

No incorpora todavía las asignaciones y reasignaciones reales por cuadrilla, la autorización de integrantes sobre órdenes/rutas, las fotografías obligatorias de cierre, la sincronización offline de esas fotografías ni la auditoría integral. Esas funciones requieren modificaciones coordinadas de backend, persistencia y pruebas reales. No debe considerarse cerrado el documento de correcciones con este parche. No se modifican los controles de acceso existentes para resolver un municipio de prueba sin cobertura.
