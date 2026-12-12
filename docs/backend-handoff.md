Backend Handoff — goDeluxe
===========================

Resumen rápido
-------------
Este documento reúne lo esencial que el equipo de servidor debe proveer/implementar para que el cliente móvil (repo) se conecte correctamente: recursos detectados (RDS, ElastiCache, S3, Lambdas), contrato GraphQL (AppSync), variables de entorno, formatos de payload y recomendaciones de seguridad.

Recursos detectados (del PDF y del repo)
----------------------------------------
- RDS host: godeluxe-db.c7i828800a5s.us-east-2.rds.amazonaws.com
- ElastiCache (Redis) cluster: godeluxe-geo-redis (us-east-2)
- S3 bucket para documentos/perfiles: godeluxe-documentos-perfil
- Lambdas (nombres referenciados): godeluxe-auth-sync, godeluxe-driver-update
- Seguridad / VPC: Security Group mencionado (sg-0219f8afee66dcee8)

Qué entregar al cliente (archivo de configuración / variables de entorno)
---------------------------------------------------------------------------
El backend debe proporcionar al equipo móvil un archivo `aws-exports.js` o un conjunto de variables de entorno públicas/seguras. Nombres recomendados (usar `config/env.example.server` como plantilla):

- APPSYNC_GRAPHQL_ENDPOINT=https://<your-appsync-id>.appsync-api.<region>.amazonaws.com/graphql
- APPSYNC_REGION=us-east-2
- APPSYNC_AUTH_MODE=AMAZON_COGNITO_USER_POOLS   # o API_KEY (no recomendado en prod)
- COGNITO_USER_POOL_ID=us-east-2_xxxxx
- COGNITO_APP_CLIENT_ID=xxxxxxxxxxxxxxxxxxxx

- S3_BUCKET_PROFILE=godeluxe-documentos-perfil

- RDS_HOST=godeluxe-db.c7i828800a5s.us-east-2.rds.amazonaws.com
- RDS_PORT=5432
- RDS_USER= (guardar en Secrets Manager)
- RDS_PASSWORD_SECRET_ARN=arn:aws:secretsmanager:... (opcional: poner ARN)

- REDIS_HOST= (elasticache endpoint)
- REDIS_PORT=6379

- STRIPE_SECRET_KEY_SECRET_ARN=arn:aws:secretsmanager:...

- AWS_REGION=us-east-2

Si el backend expone endpoints REST adicionales:
- API_BASE_URL=https://api.example.com/api/v1
- REALTIME_WS_URL=wss://realtime.example.com (solo si no usan AppSync subscriptions)

Formatos de payload que espera el cliente
----------------------------------------
1) Driver marker (ActiveTrip / seguimiento realtime)

```json
{
  "latitude": 21.5026,
  "longitude": -104.8951,
  "name": "José Pérez",
  "description": "Comfort • ABC123",
  "vehicleType": "Comfort",
  "licensePlate": "ABC123",
  "eta": 4,
  "rating": 4.9
}
```

2) Car / driver list (nearby)

```json
{
  "id": "car_123",
  "driverUsername": "juan",
  "latitude": 21.50,
  "longitude": -104.89,
  "heading": 120,
  "isAvailable": true,
  "type": "UberX",
  "eta_min": 3,
  "rating": 4.8
}
```

3) Order model (amplify schema)

```json
{
  "id": "order_123",
  "passengerUsername": "maria",
  "originLat": 21.50,
  "originLng": -104.89,
  "destLat": 21.51,
  "destLng": -104.88,
  "status": "PENDING",
  "carId": null
}
```

Realtime / Subscriptions
------------------------
- Recomendado: AppSync Subscriptions (el cliente ya usa `amplify/data` y `observeQuery`). Proveer `APPSYNC_GRAPHQL_ENDPOINT` y configurar AppSync con Cognito User Pool.
- Si se implementa WebSocket propio: autenticar el handshake con Cognito token (Authorization: Bearer <token>) y soportar canales: `trip:{tripId}`, `area:{areaKey}` (geohash) y `user:{userId}`.
- Para nearby-driver updates, publicar por `areaKey` (geohash prefix) para filtrar publicaciones.

Publicación de eventos AppSync (ejemplo rápido)
-----------------------------------------------
Node.js (invocado desde Lambda) — publicar una mutation que dispare suscripción:

```js
const https = require('https');
const APPSYNC_URL = process.env.APPSYNC_GRAPHQL_ENDPOINT;
const APPSYNC_KEY = process.env.APPSYNC_API_KEY; // opcional si se usa API Key

const mutation = `mutation PublishTrip($input: PublishInput!) { publishTripEvent(input:$input){ id status } }`;

const payload = JSON.stringify({ query: mutation, variables: { input: { tripId: 'order_123', status: 'searching' } } });

const url = new URL(APPSYNC_URL);
const opts = {
  hostname: url.hostname,
  path: url.pathname,
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    'x-api-key': APPSYNC_KEY,
  },
};

const req = https.request(opts, (res) => { /* ... */ });
req.write(payload); req.end();
```

(Preferible: usar AppSync SDK / AWS AppSync Publish API si se desea mayor seguridad.)

Seguridad y secretos
--------------------
- No incluir secrets en el repo. Guardar STRIPE keys, DB credentials y APPSYNC API keys en AWS Secrets Manager o Parameter Store.
- Usar Cognito User Pools para autorizar AppSync; validar `sub` en resolvers owner-only.
- RDS/Redis en VPC: Lambda que acceda a RDS/Redis debe tener permisos y configurarse en VPC.

Checklist mínimo para entregar al cliente
----------------------------------------
- [ ] AppSync GraphQL endpoint (URL) y método de auth (Cognito + IDs) o API Key.
- [ ] Cognito: User Pool ID y App Client ID.
- [ ] S3 bucket name para perfiles.
- [ ] Redis endpoint.
- [ ] RDS endpoint (host+port) y ARN de secret (para DB credentials).
- [ ] URL del WS (si no usan AppSync subscription).
- [ ] (Si aplica) Stripe webhook URL y datos de verificación.
- [ ] Documentar cualquier campo adicional en payloads (ej: `vehicleType` exacto para mapping de iconos).

Notas finales
-------------
- En el repo ya están: `graphql/schema.graphql` (schema recomendada) y `openapi.yaml` (contrato REST mínimo). El backend debe implementar/validar contra esos contratos.
- Si quieres, puedo generar automáticamente un `aws-exports.js` de ejemplo con las variables que me entreguen.

Contacto
--------
Si quieres, genero ahora:
- `config/env.example.server` (plantilla de variables) y `docs/backend-handoff.md` (este archivo ya creado), o
- `aws-exports.js` ejemplo listo para pegar en el cliente.


