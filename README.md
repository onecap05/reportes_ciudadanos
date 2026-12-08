# UrbanGo — plataforma de reportes ciudadanos

**Estado:** el frontend Midnight Civic usa el Gateway para identidad, geografía, comunidad, notificaciones y sugerencias de categorías. [Guía del frontend](frontend/README.md).

## Contenido

- **5 servicios ASP.NET Core 10**: identity, incident, geospatial, community y notification.
- **API Gateway** YARP con rutas `/api/identity`, `/api/incidents`, `/api/geo`, `/api/community`, `/api/notifications`.
- **Capas DDD** por servicio: Api, Application, Domain, Infrastructure.
- **Contrato de eventos** compartido versionado (solo DTO de integración).
- **Docker Compose**: PostgreSQL 17 + PostGIS 3.7, RabbitMQ 4.2, MinIO y frontend React/Vite.
- **Primer endpoint funcional:** sugerencias de categorías de reportes por palabras clave, sin elegir la categoría automáticamente.

## Requisitos

- Docker Desktop funcionando con contenedores Linux (WSL2 recomendado en Windows).
- Para ejecutar con Docker, **no necesitas instalar .NET ni Node localmente**.
- Para desarrollo fuera de Docker: SDK .NET 10 y Node.js compatible con Vite 7.
- Puertos locales libres: **5173, 8080, 5432, 15672, 9000, 9001**.

## Inicio en Windows (PowerShell)

Abre PowerShell desde la carpeta que contiene `compose.yml`.

```powershell
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
# Cambia contraseñas de .env antes de desplegar fuera del equipo.
docker compose -f compose.yml config --quiet
# Primera compilación descarga varias imágenes y paquetes.
docker compose -f compose.yml up --build -d
docker compose -f compose.yml ps
powershell -ExecutionPolicy Bypass -File .\scripts\smoke.ps1
```

Accesos desde tu computadora:

- Portal UrbanGo: http://localhost:5173
- Gateway: http://localhost:8080/health
- Identity: http://localhost:8080/api/identity/health
- Incident: http://localhost:8080/api/incidents/health
- Geospatial: http://localhost:8080/api/geo/health
- Community: http://localhost:8080/api/community/health
- Notification: http://localhost:8080/api/notifications/health
- RabbitMQ: http://localhost:15672 (credenciales del `.env`)
- MinIO: http://localhost:9001 (credenciales del `.env`)

Ejemplo directo de sugerencias: 

```
http://localhost:8080/api/incidents/categories/suggestions?text=se%20fue%20la%20luz
```

**Importante:** el primer `docker compose up` construye **seis proyectos backend más frontend** y puede consumir recursos considerables. Si algún contenedor falla, revisa primero:

```powershell
docker compose -f compose.yml logs --tail=100 api-gateway incident-service postgres
```

Para parar conservando los datos:

```powershell
docker compose -f compose.yml down
```

> No ejecutes `down -v` si deseas conservar volúmenes de PostgreSQL, RabbitMQ y MinIO.

## Rutas de trabajo con OSRM

El perfil opcional `routing` de Compose habilita los recorridos sugeridos desde Incident. Requiere un extracto de OpenStreetMap para Xalapa y Coatepec y un grafo MLD preprocesado. El servicio habitual funciona con el perfil desactivado. [Preparar el grafo y consultar la API municipal](backend/services/incident-service/README.md#recorridos-sugeridos-para-órdenes-de-trabajo)

## Desarrollo en local sin Docker para frontend

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

El proxy de Vite apunta al API Gateway en localhost:8080. Si frontend corre dentro de Compose, usa la DNS interna `api-gateway:8080`.

## Compilación local del backend

Desde la raíz del repositorio:

```powershell
dotnet build backend/UrbanGo.slnx
```

## Organización

```text
reportesCiudadanos/
├── frontend/                         # Una aplicación React con cuatro portales
├── backend/
│   ├── services/
│   │   ├── identity-service/
│   │   ├── incident-service/
│   │   ├── geospatial-service/
│   │   ├── community-service/
│   │   └── notification-service/
│   ├── gateway/UrbanGo.ApiGateway/
│   ├── shared/UrbanGo.Shared.Contracts/
│   ├── infrastructure/postgres/init/
│   ├── UrbanGo.slnx
│   ├── Directory.Build.props
│   └── .dockerignore
├── scripts/
├── docs/
├── .env.example
├── .gitignore
├── README.md
└── compose.yml
```

Los cinco servicios y el Gateway se construyen con `backend/` como contexto de Docker. Los Dockerfiles y proyectos de la solución usan rutas relativas a esa estructura.

## Persistencia

Al inicializar un volumen **nuevo**, `backend/infrastructure/postgres/init/01-create-databases.sh` crea las cinco bases de datos. PostGIS se habilita en `geospatial_db`. El proyecto Compose `urbango` conserva los identificadores físicos `baches_postgres_data`, `baches_rabbitmq_data` y `baches_minio_data` para acceder a los datos de instalaciones anteriores.

Con PostgreSQL en ejecución, `powershell -File scripts/initialize-service-schemas.ps1` aplica las migraciones de Identity y los esquemas de Community y Notification. Requiere .NET SDK 10 y `dotnet-ef` 10. Para Geospatial, usa su [guía de migración e importación](backend/services/geospatial-service/README.md).

### Migración de una instalación previa

Conserva el `.env` existente. Antes de detener el proyecto anterior, consulta el hostname de RabbitMQ y guárdalo como `RABBITMQ_HOSTNAME` en ese archivo. RabbitMQ utiliza ese valor para localizar sus datos dentro del volumen.

```powershell
docker inspect --format '{{.Config.Hostname}}' baches-rabbitmq-1
docker compose build
docker compose -p baches stop
docker compose up -d --build
powershell -ExecutionPolicy Bypass -File .\scripts\smoke.ps1
```

Una vez comprobado el arranque de UrbanGo y el acceso a los datos, retira los contenedores anteriores con `docker compose -p baches down`. Conserva los volúmenes durante la migración.

Identity, Geospatial, Community y Notification usan sus almacenes y contratos actuales. La creación y persistencia de reportes, la publicación de eventos de Incident y la carga de evidencia quedan pendientes.

## Seguridad de desarrollo

- Todas las credenciales son **de ejemplo, no sirven para producción**.
- `.env` está excluido de Git; no subir secretos, tokens ni llaves al repositorio.
- Los puertos administrativos están publicados solo en `127.0.0.1`.
- La API no está autenticada aún; los endpoints existentes son de salud y sugerencias públicas.

## Siguientes pasos

Ver `docs/architecture.md` y `docs/roadmap.md`. Primero probaremos que todo levante, luego implementaremos el **Identity Service** y la **validación municipal PostGIS**, antes de permitir crear reportes reales.
