# Despliegue: push verificado y reoferta a los 2 minutos

El flujo usa dos streams: `Order` para viajes nuevos/cancelaciones y
`DriverOrderDecline` para programar una reoferta dirigida al conductor que
rechazó. La reoferta espera 120 segundos en SQS y vuelve a validar orden,
conductor, sesión, vehículo y servicio antes de enviar FCM.

## 1. Crear el modelo AppSync

Ejecuta `amplify push` después de revisar el modelo `DriverOrderDecline` en
`amplify/backend/api/godeluxe/schema.graphql`. Confirma que su tabla DynamoDB
tenga stream `NEW_IMAGE` y habilita TTL usando el atributo `ttl`.

Inmediatamente después de cada `amplify push`, restaura el User Pool
passwordless de DriverApp como proveedor adicional de AppSync y del Identity
Pool. Amplify administra un pool histórico distinto y puede sobrescribir esta
asociación aunque `Auth` aparezca como `No Change`:

```powershell
npm run sync:driver-auth-infrastructure
```

El comando debe indicar que el pool de DriverApp fue agregado o que ya estaba
configurado. No reemplaces `AMPLIFY_USER_POOL_ID` ni
`AMPLIFY_USER_POOL_WEB_CLIENT_ID` en `.env` con los valores del pool histórico
de Amplify.

Anota el nombre de tabla y el ARN del stream más reciente. El nombre esperado
es similar a `DriverOrderDecline-ighbnatywjdc3jucff2n4suz7u-dev`.

## 2. Crear SQS y los triggers

Despliega `reoffer-infrastructure.yaml` como stack de CloudFormation. Proporciona:

- `FunctionName=godeluxe-order-push`
- `DeclineStreamArn=<ARN del stream DriverOrderDecline>`

El stack crea `godeluxe-order-reoffer`, su DLQ y los event source mappings para
SQS y el stream de rechazos. Conserva también el trigger existente del stream
`Order` con imágenes nuevas y viejas.

## 3. Permisos y variables

Agrega al rol de ejecución la política `iam-policy.json`. Sustituye el comodín
de `DriverOrderDecline-*-dev` por el nombre exacto si la política de tu cuenta
no permite comodines.

Configura estas variables en la Lambda:

- `FIREBASE_SERVICE_ACCOUNT_JSON`
- `PROVIDER_TABLE=Provider-ighbnatywjdc3jucff2n4suz7u-dev`
- `CAR_TABLE=Car-ighbnatywjdc3jucff2n4suz7u-dev`
- `ORDER_TABLE=Order-ighbnatywjdc3jucff2n4suz7u-dev`
- `DECLINE_TABLE=<nombre exacto de DriverOrderDecline>`
- `REOFFER_QUEUE_URL=<ReofferQueueUrl del stack>`

## 4. Código de Lambda y DriverApp

Sube un ZIP cuya raíz contenga `index.js`, `orderPushCore.js` y `package.json`.
`package.json` debe conservar `"type": "module"`; el handler es
`index.handler`. Node.js 24 incluye AWS SDK v3.

Publica después el JavaScript actualizado de DriverApp. En primer plano la
orden se muestra dentro de la app sin notificación ni sonido. En segundo plano
o cerrada, Notifee muestra la alerta validada.

## Verificación

1. Prueba `{ "Records": [] }`; debe responder `{ "ok": true, "processed": 0 }`.
2. Una orden nueva debe registrar `push_sent` y `fcm_delivery_result`.
3. Al rechazar debe aparecer `decline_received` y `reoffer_queued`.
4. Después de 120 segundos debe aparecer `reoffer_push_sent`, siempre que la
   orden siga `PENDING` y el conductor continúe elegible.
5. Si la orden fue tomada/cancelada, debe aparecer `reoffer_skipped` y no debe
   sonar ninguna notificación.
6. Revisa periódicamente `godeluxe-order-reoffer-dlq`; debe permanecer vacía.

Los logs sólo incluyen métricas y razones técnicas, nunca tokens, direcciones
ni datos financieros.
