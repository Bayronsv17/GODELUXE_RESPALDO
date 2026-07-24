# Lambdas del conductor

Esta carpeta contiene únicamente las funciones backend que pertenecen al flujo
del conductor. El código fuente y los archivos de infraestructura se versionan;
los ZIP de despliegue y `node_modules` se generan localmente y no se suben.

## Funciones

| Carpeta | Handler | Responsabilidad |
| --- | --- | --- |
| `cognito-infobip-sms` | `index.handler` desde `index.mjs` | Descifra y envía por Infobip los códigos OTP de Cognito. |
| `order-push` | `index.handler` | Procesa órdenes, rechazos y reofertas, y envía notificaciones FCM. |
| `stripe-wallet` | `index.handler` | Gestiona wallet, Stripe Connect, pagos, retiros y rendimiento. |

## Instalación y pruebas

Cada función mantiene su propio `package.json` y lockfile:

```sh
cd backend-lambdas/cognito-infobip-sms
npm ci
npm test

cd ../order-push
npm ci
npm test

cd ../stripe-wallet
npm ci
npm test
```

`npm test` valida la sintaxis de Cognito y ejecuta las pruebas Node disponibles
para órdenes y wallet. Las pruebas no contactan servicios de AWS, Firebase,
Infobip o Stripe.

## Configuración

Las credenciales nunca deben guardarse en esta carpeta ni incluirse en el ZIP.
Configura secretos mediante AWS Systems Manager Parameter Store o variables
cifradas de Lambda.

### `cognito-infobip-sms`

- `INFOBIP_API_KEY_PARAMETER`
- `INFOBIP_BASE_URL`
- `INFOBIP_SENDER`
- `COGNITO_KMS_KEY_ARN`
- `TRIAL_ALLOWED_DESTINATION`

### `order-push`

- `PROVIDER_TABLE`
- `CAR_TABLE`
- `ORDER_TABLE`
- `DECLINE_TABLE`
- `REOFFER_QUEUE_URL`
- `FIREBASE_SERVICE_ACCOUNT_JSON`

### `stripe-wallet`

- `API_GODELUXE_PROVIDERTABLE_NAME`
- `API_GODELUXE_ORDERTABLE_NAME`
- `API_GODELUXE_CARTABLE_NAME`
- `API_GODELUXE_DRIVERBALANCETABLE_NAME`
- `API_GODELUXE_DRIVERBALANCEMOVEMENTTABLE_NAME`
- `API_GODELUXE_PAYOUTTABLE_NAME`
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `WEEKLY_PAYOUT_ADMIN_SECRET`
- `PLATFORM_FEE_BPS` (opcional)
- `DRIVER_DEBT_LIMIT_CENTS` (opcional)
- `AMPLIFY_SSM_ENV_CONFIG` (cuando Amplify inyecta secretos desde SSM)

Consulta `order-push/DEPLOY_ORDER_PUSH.md` y
`stripe-wallet/DEPLOY_PERFORMANCE.md` para la infraestructura y verificaciones
específicas. Genera siempre el ZIP desde la carpeta de la función, con el
handler en la raíz del paquete, y no conserves el archivo generado en Git.
