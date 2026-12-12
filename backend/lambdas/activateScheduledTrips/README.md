# activateScheduledTrips

Lambda de barrido para activar viajes programados.

## Qué hace

1. Consulta órdenes con `status = SCHEDULED`.
2. Filtra las que tienen `scheduledFor <= now`.
3. Cambia su estado a `PENDING`.
4. Publica evento `ScheduledTripReady` en EventBridge para disparar matching.

## Variables de entorno

- `GRAPHQL_ENDPOINT`: endpoint de AppSync.
- `GRAPHQL_API_KEY`: api key con permisos para leer/actualizar órdenes.
- `EVENT_BUS_NAME`: bus de EventBridge (`default` por omisión).

## Regla sugerida EventBridge Scheduler

- Frecuencia: `rate(1 minute)`.
- Target: esta Lambda.

## Siguiente integración

Conectar consumidor del evento `ScheduledTripReady` al proceso de matching de conductores.