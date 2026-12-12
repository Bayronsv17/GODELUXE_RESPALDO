Guía AppSync GraphQL — goDeluxe

Propósito
- El esquema en `schema.graphql` es el contrato entre el cliente móvil y AppSync.
- El backend debe implementar los resolvers (Lambda o DynamoDB) y publicar eventos de suscripción.

Autenticación
- Usar Cognito User Pool como proveedor de autenticación para AppSync.
- El cliente envía el JWT de Cognito (ID o Access token) mediante el encabezado `Authorization: <token>`.
- Aplicar validaciones de propietario en recursos ligados al usuario (por ejemplo, `listUserTrips` debe verificar que `userId` === el `sub` del token).

Infra recomendada (AWS)
- AppSync (API GraphQL)
- Lambda para resolvers complejos (`estimateTrip`, `createTrip`, matching)
- Tablas DynamoDB:
  - Users (PK: USER#<userId>)
  - Drivers (PK: DRIVER#<driverId>), GSI para geohash (GSI1: geoHash, timestamp)
  - Trips (PK: TRIP#<tripId>), GSI por userId y status
  - TripEvents (PK: TRIP#<tripId>#EVENT#<ts>)
  - Payments (PK: PAYMENT#<id>)
- Suscripciones gestionadas por AppSync: las Lambdas o servicios deben llamar al API de publicación de AppSync o usar resolvers de Mutation para disparar suscripciones.

Notas de diseño para realtime
- Para actualizaciones por área en el mapa: el servidor debe calcular un `areaKey` (prefijo de geohash) para publicar eventos `onNearbyDriverUpdate`.
- Para seguimiento de viaje: publicar `onTripUpdate` cuando cambie la ubicación del conductor o el estado del viaje.
- Escalado: AppSync soporta suscripciones, pero el volumen de publicaciones importa; considerar batching/agrupación.

Resolvers
- `estimateTrip`: Lambda; llamar a proveedor de rutas/direcciones (Google Directions) o usar un estimador interno.
- `createTrip`: Lambda; crear el registro del Trip en la BD, encolar un trabajo de matching (SQS), devolver el Trip (status = `searching`). Publicar `onUserNotification` y opcionalmente `onTripUpdate`.
- `cancelTrip` / `confirmPickup` / `completeTrip`: Lambdas que actualizan la BD, publican actualizaciones y desencadenan flujos de pago al completar.
- `nearbyDrivers`: Lambda o resolver de pipeline en AppSync que consulte la GSI de Drivers por rango de geohash y filtre/annote el ETA.

Pruebas y mocks
- Usar mocking local de AppSync o `amplify mock` para probar el esquema localmente.
- Crear una Lambda de prueba pub/sub que publique eventos de suscripción en AppSync para QA.

Integraciones
- Pagos: Stripe (crear PaymentIntent vía Lambda; verificar webhooks con AWS Lambda + API Gateway o con la URL de webhook de Stripe que actualice DynamoDB y publique eventos de suscripción).
- Push: la mutación `registerPushToken` persiste tokens en la BD y activa SNS/Pinpoint para notificaciones.

Entregables para el desarrollador backend
- `schema.graphql` (presente)
- Para cada Mutation/Query: mapeo a la tabla DynamoDB y los índices necesarios
- Ejemplos de stubs de Lambda para resolvers (opcional) — puedo generarlos si lo deseas.

Si quieres, genero ahora:
- A) Plantilla de resolvers Lambda en Node.js para `estimateTrip`, `createTrip`, `getTrip` y publicación de eventos de suscripción; o
- B) Archivos de `amplify` (schema + directivas `@model`/`@auth`) listos para `amplify push` (si usas Amplify CLI).

Elige A o B y lo preparo.