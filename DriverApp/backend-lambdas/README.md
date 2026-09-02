# Lambdas del conductor

Esta carpeta contiene únicamente las funciones backend que pertenecen al flujo
del conductor. El código fuente y los archivos de infraestructura se versionan;
los ZIP de despliegue y `node_modules` se generan localmente y no se suben.

## Funciones

| Carpeta | Handler | Responsabilidad |
| --- | --- | --- |
| `cognito-aws-notify-sms` | `index.handler` desde `index.mjs` | Descifra y envía por AWS End User Messaging Notify los códigos OTP de Cognito. Es la integración recomendada. |
| `cognito-infobip-sms` | `index.handler` desde `index.mjs` | Integración Infobip anterior. Se conserva temporalmente sólo como rollback durante la migración. |
| `order-push` | `index.handler` | Procesa órdenes, rechazos y reofertas, y envía notificaciones FCM. |
| `stripe-wallet` | `index.handler` | Gestiona wallet, Stripe Connect, pagos, retiros y rendimiento. |

## Instalación y pruebas

Cada función mantiene su propio `package.json` y lockfile:

```sh
cd backend-lambdas/cognito-aws-notify-sms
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

### `cognito-aws-notify-sms` (recomendada)

- `AWS_NOTIFY_CONFIGURATION_ID`
- `AWS_NOTIFY_TEMPLATE_ID` (opcional si la configuración tiene plantilla predeterminada)
- `COGNITO_KMS_KEY_ARN`
- `AWS_NOTIFY_ALLOWED_DESTINATIONS` (lista `+52...` separada por comas; usar `*` sólo al abrir producción)
- `AWS_NOTIFY_TTL_SECONDS` (opcional; valor predeterminado: `120`)

No requiere API key ni secretos de un proveedor externo. La Lambda usa las
credenciales temporales de su rol de ejecución. Consulta
`DEPLOY_AWS_NOTIFY_SMS.md` para crear la configuración, probarla y conectarla a
Cognito.

### `cognito-infobip-sms` (rollback temporal)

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

Las rutas privadas de wallet deben estar protegidas en API Gateway por un
autorizador JWT de Cognito. La Lambda solo acepta los claims ya verificados en
`requestContext.authorizer`; no confÃ­a en un JWT simplemente decodificado.
`/wallet/stripe-webhook` y `/wallet/redirect` siguen siendo pÃºblicas, pero el
webhook rechaza eventos sin `STRIPE_WEBHOOK_SECRET`, con firma invÃ¡lida o con
mÃ¡s de cinco minutos de antigÃ¼edad.

Si usas `AMPLIFY_SSM_ENV_CONFIG`, mantÃ©n `STRIPE_SECRET_KEY` y
`STRIPE_WEBHOOK_SECRET` como `SecureString` en las rutas seÃ±aladas. Si los
configuras directamente en Lambda, esos valores tienen prioridad; no mezcles
una clave directa con el secreto de webhook Ãºnicamente en SSM.

Consulta `order-push/DEPLOY_ORDER_PUSH.md` y
`stripe-wallet/DEPLOY_PERFORMANCE.md` para la infraestructura y verificaciones
específicas. Genera siempre el ZIP desde la carpeta de la función, con el
handler en la raíz del paquete, y no conserves el archivo generado en Git.
