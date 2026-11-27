# ADR-0001 — Cinco servicios por capacidad de negocio

Estado: propuesta inicial acordada para desarrollo académico.

Se eligen Identity, Incident, Geospatial, Community y Notification. Se fusionan gestión municipal con incidentes, y geografía con clustering real, para evitar que las transacciones de estados o las consultas espaciales queden excesivamente fragmentadas.

La separación sigue límites de dominio, no componentes UI ni algoritmos aislados. Cada servicio controla su modelo y esquema persistente. El Gateway no contiene reglas de dominio. RabbitMQ no sustituye al Notification Service.

Consecuencia: Incident será el servicio más grande y se modularizará internamente (CitizenReports, Incidents, WorkOrders, Categories, Crews). Si las operaciones municipales crecen, se reevaluará extraerlas más adelante.
