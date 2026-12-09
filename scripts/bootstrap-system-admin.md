# Primer administrador general de UrbanGo

El aprovisionamiento inicial usa una cuenta dedicada, activa y con correo confirmado. La herramienta solo acepta Docker local, el proyecto de desarrollo de este repositorio y un Gateway enlazado a loopback. PostgreSQL comprueba la elegibilidad dentro de una transacción. El registro de auditoría identifica la cuenta habilitada y la fecha. Esta operación local carece de un actor autenticado de UrbanGo.

## Preparación del entorno

Verifica el respaldo de `identity_db` antes de migrar una instalación con datos. Compila las imágenes desde la raíz y ejecuta la migración incremental de Identity antes de publicar el frontend.

```powershell
docker compose build identity-service geospatial-service notification-service api-gateway frontend
docker compose run --rm --no-deps -T identity-service migrate
docker compose up -d --no-deps identity-service geospatial-service notification-service api-gateway
curl.exe -s -o NUL -w "%{http_code}" http://localhost:8080/api/identity/admin/access
docker compose up -d --no-deps frontend
```

El acceso sin sesión debe devolver HTTP 401. El contenedor habitual de Identity inicia su API y deja las migraciones a la operación explícita anterior.

## Cuenta dedicada y activación

1. Abre UrbanGo en `http://localhost:5173` y usa **Registrarse** con un correo dedicado que puedas verificar. En desarrollo, configura Notification para Mailpit antes de enviar correos de prueba.
2. Recibe el código, abre **Verificar mi correo** y completa la verificación con Identity. Usa la contraseña definida por el titular.
3. Ejecuta el diagnóstico de solo lectura.

```powershell
$correoAdmin = Read-Host 'Correo de la cuenta dedicada'
.\scripts\bootstrap-system-admin.ps1 -Email $correoAdmin
```

4. Si el diagnóstico indica `ready`, y tienes autorización expresa, ejecuta la asignación de abajo. Introduce `APROVISIONAR-ADMIN` en la confirmación interactiva.

```powershell
.\scripts\bootstrap-system-admin.ps1 -Email $correoAdmin -Apply
```

5. Inicia sesión en `http://localhost:5173/iniciar-sesion` con la cuenta dedicada. La redirección abre `/admin` o el selector de portales si tienes más de un rol de personal.

El bootstrap inicial rechaza nuevas altas después de que exista un ADMIN. Recupera la cuenta existente con el flujo de Identity cuando proceda. Para una pérdida completa de acceso, escala al responsable de la base de datos y utiliza un procedimiento de recuperación autorizado y auditado. El bootstrap municipal anterior queda reservado a instalaciones previas a la migración de administración.

## Correo local

Ejecuta estos comandos en una sesión de PowerShell dedicada antes de registrar usuarios o enviar invitaciones de prueba. El cambio se aplica a Notification y el archivo `.env` se conserva.

```powershell
$env:SMTP_HOST = 'mailpit'
$env:SMTP_PORT = '1025'
$env:SMTP_ENABLE_TLS = 'false'
$env:SMTP_FROM = 'no-reply@urbango.test'
$env:SMTP_USERNAME = ''
$env:SMTP_PASSWORD = ''
docker compose up -d --no-deps mailpit notification-service
```

Consulta los mensajes en `http://localhost:8025`. Verifica que las invitaciones de desarrollo apunten al origen de tu frontend. Identity usa `http://localhost:5173` en Development y requiere `Administration:PublicOrigin` en otros ambientes. Su valor debe ser un origen HTTPS fuera de loopback. Reenvía una invitación cuando corrijas la configuración de entrega. El reenvío invalida el enlace anterior y tiene un intervalo mínimo de un minuto.
