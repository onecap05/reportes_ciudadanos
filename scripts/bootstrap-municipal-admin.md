# Primer administrador municipal de UrbanGo

La herramienta se ejecuta desde el repositorio con Windows PowerShell 5.1 o PowerShell 7 y Docker Compose v2. Requiere el proyecto local `urbango` iniciado con el `compose.yml` de este repositorio, PostgreSQL 17 con el esquema de Identity, Identity en `Development` y el Gateway publicado en `127.0.0.1:8080`. Solo admite sockets locales estándar de Docker. Ejecuta los comandos en una terminal que tengas autorización para usar con ese entorno.

## Preparar la cuenta

1. Abre `http://localhost:5173/registro` y registra una cuenta dedicada de prueba con un correo bajo tu control.
2. Solicita el código de verificación y complétala desde Identity. Consulta Mailpit si el correo local está configurado para entregarlo allí. Si el entorno usa otro transporte, utiliza el buzón autorizado que corresponda.
3. Consulta el estado de la cuenta y los permisos de Xalapa. Sustituye el correo cuando PowerShell lo solicite.

```powershell
$correo = Read-Host 'Correo verificado de la cuenta dedicada'
$xalapa = '758e8050-dd8a-4d87-b831-8a690b2cbe8c'
.\scripts\bootstrap-municipal-admin.ps1 -Email $correo -MunicipalityId $xalapa
```

El diagnóstico verifica en Geospatial que el municipio exista y esté activo. En una transacción de solo lectura, consulta los permisos actuales del municipio y comprueba que la cuenta de Identity exista, esté activa y tenga el correo confirmado. Un resultado `Eligible Identity account ID` identifica la cuenta apta. Cualquier asignación `municipal` en ese municipio, incluso de una cuenta inactiva, bloquea el alta inicial. Un permiso `worker` por sí solo no la bloquea.

## Aplicar tras obtener autorización

Comprueba el identificador de la cuenta y el municipio mostrados en el diagnóstico. Con autorización expresa para **esa cuenta y ese municipio**, ejecuta lo siguiente en la misma terminal.

```powershell
.\scripts\bootstrap-municipal-admin.ps1 -Email $correo -MunicipalityId $xalapa -Apply
```

Escribe exactamente `APROVISIONAR` en el aviso interactivo. La herramienta comprueba de nuevo el contenedor de PostgreSQL, el municipio y el estado de Identity. Dentro de la transacción usa el mismo bloqueo de asignaciones que Identity, bloquea la fila del usuario y verifica que su UUID coincida con el que se mostró antes de confirmar. Guarda únicamente el rol `municipal` de ese par cuenta-municipio.

Conserva el UUID de la cuenta, el UUID municipal, la fecha UTC que devolvió la herramienta y la referencia de autorización en el registro local de la operación. Queda `AssignedBy = NULL` porque el aprovisionamiento se realiza fuera de una sesión administrativa de Identity. No guardes contraseñas ni tokens en ese registro.

Inicia sesión desde `http://localhost:5173/iniciar-sesion`. Si la cuenta ya tenía una sesión abierta, ciérrala y vuelve a entrar para cargar los permisos. Abre `http://localhost:5173/municipio`. Desde `http://localhost:5173/municipio/personal`, utiliza **Asignar permiso** para incorporar cuentas existentes, activas y verificadas como `worker` o `municipal` dentro de Xalapa.

## Revertir una asignación de prueba

Si existe otro administrador activo y verificado en el mismo municipio, inicia sesión con esa cuenta y usa **Revocar** en Personal municipal sobre el rol de la cuenta de prueba. Identity protege al último administrador activo.

Si se quiere dejar el municipio de prueba sin administradores, solicita una autorización separada para que la persona responsable de PostgreSQL local revierta la fila inicial. En una transacción sobre `identity_db`, debe tomar el bloqueo de `municipal_role_assignments` que usa Identity, cotejar el UUID de la cuenta, el UUID municipal, el rol `municipal`, `AssignedBy IS NULL` y la fecha del aprovisionamiento en UTC, y confirmar solo si se elimina exactamente esa fila. Si la fila no coincide, debe revertir la transacción. Después, verifica el estado con el comando de diagnóstico sin `-Apply`. Este procedimiento conserva la cuenta, sus otros roles y las asignaciones ajenas.

## Pruebas

```powershell
.\scripts\test-bootstrap-municipal-admin.ps1
```

El script usa el Gateway habitual para comprobar una consulta a un UUID inexistente y una respuesta controlada para validar el rechazo de un municipio inactivo. Las cuentas desechables y las pruebas de escritura del SQL usan un contenedor PostgreSQL separado, sin red ni puertos publicados, con datos en memoria y la imagen local que utiliza Compose. El contenedor temporal se detiene al finalizar.
