# Guía de Despliegue Manual - Stripe Connect

## Contexto

Desplegaremos los cambios de Stripe Connect manualmente a los recursos existentes:
- **User Pool**: `us-east-1_AcM4iAdY4` (legacy, compartido con app de conductor y admin)
- **AppSync**: `ov7qznh255elpp4icgtkbqzmvi` (existente)
- **Lambda**: `createPaymentIntent` (existente, necesita actualización)

## Paso 1: Actualizar Schema de AppSync

### 1.1 Abrir AWS Console
- Ir a: https://console.aws.amazon.com/appsync/
- Seleccionar región: **us-east-1**
- Buscar API: `ov7qznh255elpp4icgtkbqzmvi` (o buscar por nombre)

### 1.2 Actualizar Schema
1. Ir a pestaña **Schema**
2. Hacer clic en **Edit Schema**
3. Buscar el tipo `Provider` y agregar estos campos:

```graphql
type Provider @model @auth(rules: [
  { allow: publicApiKey },
  { allow: authenticated }
]) {
  id: ID!
  email: AWSEmail!
  username: String!
  status: String!
  phone: String
  city: String
  curp: String
  vehicleModel: String
  vehiclePlate: String
  vehicleTier: String
  earningsMultiplier: Float
  profilePhotoUri: String
  licensePhotoUri: String
  circulationCardPhotoUri: String
  reviewedAt: AWSDateTime
  rejectionReason: String
  userId: ID!
  statusIndex: String
  
  # Stripe Connect - CAMPOS NUEVOS
  stripeAccountId: String
  stripeAccountStatus: String
  stripeChargesEnabled: Boolean
  stripePayoutsEnabled: Boolean
  stripeDetailsSubmitted: Boolean
  stripeExternalAccountLast4: String
  stripeOnboardingCompletedAt: AWSDateTime
  
  # Payouts Semanales - CAMPOS NUEVOS
  pendingPayoutCents: Int
  lastPayoutAt: AWSDateTime
  totalEarningsCents: Int
}
```

4. Hacer clic en **Save Schema**
5. Esperar a que AppSync actualice las tablas DynamoDB

---

## Paso 2: Actualizar Lambda createPaymentIntent

### 2.1 Obtener el código actualizado
El código actualizado está en:
```
/Users/christianalexandermunozortiz/godeluxe/amplify/functions/createPaymentIntent/handler.ts
```

### 2.2 Compilar a JavaScript
```bash
cd /Users/christianalexandermunozortiz/godeluxe
npx tsc amplify/functions/createPaymentIntent/handler.ts --outDir /tmp/lambda-build --target ES2020 --module commonjs --esModuleInterop --skipLibCheck
```

### 2.3 Crear ZIP para Lambda
```bash
cd /tmp/lambda-build
cp /Users/christianalexandermunozortiz/godeluxe/amplify/functions/createPaymentIntent/handler.js .
zip -r createPaymentIntent.zip handler.js
```

### 2.4 Actualizar Lambda en AWS Console
1. Ir a: https://console.aws.amazon.com/lambda/
2. Seleccionar región: **us-east-1**
3. Buscar Lambda: `createPaymentIntent` (o buscar por nombre que contenga "createPaymentIntent")
4. Ir a pestaña **Code**
5. Hacer clic en **Upload from** → **.zip file**
6. Subir el archivo `createPaymentIntent.zip`
7. Hacer clic en **Deploy**

### 2.5 Verificar Variables de Entorno
1. Ir a pestaña **Configuration** → **Environment variables**
2. Verificar que existan:
   - `STRIPE_SECRET_KEY` (debe estar en Secrets Manager)
   - `GRAPHQL_ENDPOINT` (URL de AppSync)
   - `GRAPHQL_API_KEY` (API key de AppSync)
   - `COGNITO_USER_POOL_ID` = `us-east-1_AcM4iAdY4`
   - `COGNITO_USER_POOL_CLIENT_ID` = `vf43e1qv1sncte6vaeua7uifn`
   - `PAYMENTS_ALLOWED_ORIGINS` (opcional)
   - `CANCEL_PENALTY_BPS` = `2000` (opcional)

Si faltan, agregarlas manualmente.

---

## Paso 3: Crear Lambda processWeeklyPayouts

### 3.1 Compilar el código
```bash
cd /Users/christianalexandermunozortiz/godeluxe
npx tsc amplify/functions/processWeeklyPayouts/handler.ts --outDir /tmp/lambda-build --target ES2020 --module commonjs --esModuleInterop --skipLibCheck
```

### 3.2 Crear ZIP
```bash
cd /tmp/lambda-build
cp /Users/christianalexandermunozortiz/godeluxe/amplify/functions/processWeeklyPayouts/handler.js .
zip -r processWeeklyPayouts.zip handler.js
```

### 3.3 Crear Lambda en AWS Console
1. Ir a: https://console.aws.amazon.com/lambda/
2. Seleccionar región: **us-east-1**
3. Hacer clic en **Create function**
4. Seleccionar **Author from scratch**
5. Configurar:
   - **Function name**: `godeluxe-processWeeklyPayouts`
   - **Runtime**: Node.js 20.x
   - **Architecture**: x86_64
   - **Permissions**: Create a new role with basic Lambda permissions
6. Hacer clic en **Create function**

### 3.4 Subir el código
1. Ir a pestaña **Code**
2. Hacer clic en **Upload from** → **.zip file**
3. Subir el archivo `processWeeklyPayouts.zip`
4. Hacer clic en **Deploy**

### 3.5 Configurar Variables de Entorno
1. Ir a pestaña **Configuration** → **Environment variables**
2. Agregar:
   - `STRIPE_SECRET_KEY` = (ARN del secret en Secrets Manager)
   - `GRAPHQL_ENDPOINT` = `https://ov7qznh255elpp4icgtkbqzmvi.appsync-api.us-east-1.amazonaws.com/graphql`
   - `GRAPHQL_API_KEY` = `da2-wmrah4mvibgjjjkhjrepkqmp4e`
   - `PLATFORM_FEE_BPS` = `1200` (12%)

### 3.6 Configurar Permisos
1. Ir a pestaña **Configuration** → **Permissions**
2. Hacer clic en el **Role name**
3. En IAM, agregar política inline:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "appsync:GraphQL"
      ],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": [
        "secretsmanager:GetSecretValue"
      ],
      "Resource": "arn:aws:secretsmanager:us-east-1:699167785952:secret:STRIPE_SECRET_KEY-*"
    }
  ]
}
```

### 3.7 Aumentar Timeout
1. Ir a pestaña **Configuration** → **General configuration**
2. Hacer clic en **Edit**
3. Cambiar **Timeout** a **5 min 0 sec**
4. Hacer clic en **Save**

---

## Paso 4: Programar Ejecución Semanal con EventBridge

### 4.1 Crear Regla en EventBridge
1. Ir a: https://console.aws.amazon.com/events/
2. Seleccionar región: **us-east-1**
3. Hacer clic en **Create rule**
4. Configurar:
   - **Name**: `godeluxe-weekly-payouts`
   - **Description**: Processes weekly driver payouts every Monday at 00:00 UTC
   - **Rule type**: Schedule
5. Hacer clic en **Next**

### 4.2 Configurar Schedule
1. Seleccionar **Schedule pattern**
2. Seleccionar **Cron schedule**
3. Ingresar: `cron(0 0 ? * MON *)`
4. Hacer clic en **Next**

### 4.3 Configurar Target
1. Seleccionar **Target types** → **AWS service**
2. Seleccionar **Lambda function**
3. Seleccionar la función: `godeluxe-processWeeklyPayouts`
4. Hacer clic en **Next**

### 4.4 Tags y Review
1. Agregar tags si es necesario
2. Hacer clic en **Next**
3. Revisar y hacer clic en **Create rule**

---

## Paso 5: Configurar Secrets en Secrets Manager

### 5.1 Verificar STRIPE_SECRET_KEY
1. Ir a: https://console.aws.amazon.com/secretsmanager/
2. Seleccionar región: **us-east-1**
3. Buscar secret: `STRIPE_SECRET_KEY`
4. Si no existe, crearlo:
   - **Secret name**: `STRIPE_SECRET_KEY`
   - **Secret value**: `sk_test_...` (tu Stripe secret key)

### 5.2 Verificar STRIPE_WEBHOOK_SECRET
1. Buscar secret: `STRIPE_WEBHOOK_SECRET`
2. Si no existe, crearlo:
   - **Secret name**: `STRIPE_WEBHOOK_SECRET`
   - **Secret value**: `whsec_...` (webhook signing secret de Stripe)

---

## Paso 6: Configurar Webhooks en Stripe Dashboard

### 6.1 Agregar Endpoint de Webhook
1. Ir a: https://dashboard.stripe.com/webhooks
2. Hacer clic en **Add endpoint**
3. Ingresar URL del Lambda `stripeWebhook`:
   - Buscar en AWS Console → Lambda → `stripeWebhook` → Function URL
   - Copiar la URL
4. Seleccionar eventos:
   - `account.updated`
   - `transfer.created`
   - `transfer.updated`
   - `payout.paid`
   - `payout.failed`
   - `payment_intent.amount_capturable_updated`
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
   - `payment_intent.canceled`
   - `charge.refunded`
5. Hacer clic en **Add endpoint**

### 6.2 Copiar Signing Secret
1. Después de crear el endpoint, Stripe mostrará un **Signing secret**
2. Copiar el valor (empieza con `whsec_...`)
3. Guardarlo en Secrets Manager como `STRIPE_WEBHOOK_SECRET`

---

## Paso 7: Verificar Configuración

### 7.1 Probar Lambda createPaymentIntent
```bash
# Obtener un token de Cognito del pool legacy
aws cognito-idp initiate-auth \
  --auth-flow USER_PASSWORD_AUTH \
  --client-id vf43e1qv1sncte6vaeua7uifn \
  --auth-parameters USERNAME=tu_email@test.com,PASSWORD=tu_password \
  --region us-east-1

# Copiar el IdToken de la respuesta

# Probar el Lambda
curl -X POST https://TU_LAMBDA_URL.lambda-url.us-east-1.on.aws/ \
  -H "Authorization: Bearer TU_ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "action": "getDriverBalance",
    "providerId": "ID_DE_UN_PROVIDER"
  }'
```

### 7.2 Verificar Schema de AppSync
```bash
curl -X POST https://ov7qznh255elpp4icgtkbqzmvi.appsync-api.us-east-1.amazonaws.com/graphql \
  -H "Content-Type: application/json" \
  -H "x-api-key: da2-wmrah4mvibgjjjkhjrepkqmp4e" \
  -d '{
    "query": "query { listProviders(limit: 1) { items { id stripeAccountId pendingPayoutCents } } }"
  }'
```

### 7.3 Probar Lambda processWeeklyPayouts
1. Ir a AWS Console → Lambda → `godeluxe-processWeeklyPayouts`
2. Hacer clic en **Test**
3. Crear evento de prueba vacío
4. Hacer clic en **Test**
5. Verificar logs en CloudWatch

---

## Paso 8: Actualizar .env de la App

Asegurarse de que `.env` tenga los valores correctos:
```env
AMPLIFY_AUTH_USER_POOL_ID=us-east-1_AcM4iAdY4
AMPLIFY_AUTH_USER_POOL_CLIENT_ID=vf43e1qv1sncte6vaeua7uifn
AMPLIFY_AUTH_IDENTITY_POOL_ID=us-east-1:8fe028e9-beb7-46c3-b492-757d3eed4d47
AMPLIFY_DATA_URL=https://ov7qznh255elpp4icgtkbqzmvi.appsync-api.us-east-1.amazonaws.com/graphql
AMPLIFY_DATA_API_KEY=da2-wmrah4mvibgjjjkhjrepkqmp4e
CREATE_PAYMENT_INTENT_URL=https://TU_LAMBDA_URL.lambda-url.us-east-1.on.aws/
STRIPE_PUBLISHABLE_KEY=pk_test_...
```

---

## Resumen de Recursos

| Recurso | ID/ARN | Región |
|---------|--------|--------|
| User Pool | `us-east-1_AcM4iAdY4` | us-east-1 |
| App Client | `vf43e1qv1sncte6vaeua7uifn` | us-east-1 |
| AppSync API | `ov7qznh255elpp4icgtkbqzmvi` | us-east-1 |
| Lambda createPaymentIntent | (buscar por nombre) | us-east-1 |
| Lambda processWeeklyPayouts | `godeluxe-processWeeklyPayouts` (nuevo) | us-east-1 |
| Lambda stripeWebhook | (buscar por nombre) | us-east-1 |
| EventBridge Rule | `godeluxe-weekly-payouts` (nuevo) | us-east-1 |

---

## Troubleshooting

### Error: "Cannot find module"
- Verificar que el ZIP del Lambda contiene solo `handler.js`
- No incluir node_modules (Lambda ya tiene las dependencias)

### Error: "Unauthorized" en Lambda
- Verificar que `COGNITO_USER_POOL_ID` y `COGNITO_USER_POOL_CLIENT_ID` están correctos
- Verificar que el token de Cognito es del pool correcto

### Error: "Table not found" en DynamoDB
- Verificar que el schema de AppSync se actualizó correctamente
- Esperar unos minutos a que AppSync cree las tablas

### Error: "Secret not found"
- Verificar que los secrets existen en Secrets Manager
- Verificar que el Lambda tiene permisos para leer los secrets

---

---

## Apéndice: Verificación de Coherencia de Claves Stripe

### ¿Por qué es necesario?

El error `STRIPE_ACCOUNT_MISMATCH` ocurre cuando la `STRIPE_PUBLISHABLE_KEY` del cliente y la `STRIPE_SECRET_KEY` del backend pertenecen a cuentas Stripe distintas (o a modos diferentes test/live). El `client_secret` de un SetupIntent/PaymentIntent se genera con la `sk_*`, y la PaymentSheet nativa lo confirma con la `pk_*` — si las cuentas no coinciden, Stripe rechaza la operación.

### Verificar que ambas claves pertenezcan a la misma cuenta

```bash
# Leer el prefijo del secret en AWS Secrets Manager (solo primeros ~24 caracteres, seguro)
aws secretsmanager get-secret-value \
  --secret-id STRIPE_SECRET_KEY \
  --region us-east-1 \
  --query SecretString --output text | cut -c1-24
```

Comparar con la clave en el `.env` del cliente (línea `STRIPE_PUBLISHABLE_KEY`):

| Clave | Prefijo esperado | Modo |
|---|---|---|
| publishable (`.env`) | `pk_test_51XXXX...` o `pk_live_51XXXX...` | Test / Live |
| secret (Secrets Manager) | `sk_test_51XXXX...` o `sk_live_51XXXX...` | Test / Live |

Ambos deben tener **el mismo bloque `51XXXX...`** (misma cuenta) y **el mismo prefijo `_test_` o `_live_`** (mismo modo).

### Rotar un secret incorrecto

```bash
aws secretsmanager update-secret \
  --secret-id STRIPE_SECRET_KEY \
  --secret-string 'sk_test_51TZgVfEz...' \
  --region us-east-1
```

Forzar cold start de las Lambdas para que recojan el nuevo valor:

```bash
# Encontrar el nombre exacto de la Lambda por su Function URL
aws lambda list-function-url-configs --region us-east-1

# Forzar cold start
aws lambda update-function-configuration \
  --function-name <nombre-de-la-lambda> \
  --description "rotate $(date +%s)" \
  --region us-east-1
```

### Interpretar el error `STRIPE_ACCOUNT_MISMATCH`

Si el error aparece en la app (no el error genérico de Stripe), significa que la app detectó la incoherencia antes de enviar la confirmación a Stripe. Pasos:
1. Verificar los prefijos con el comando de arriba.
2. Si no coinciden, rotar la clave incorrecta (paso anterior).
3. Limpiar caché de la app (reinstalar o `npx react-native start --reset-cache`).

---

## Siguiente Paso

Después de completar todos los pasos, compartir `docs/driver-app-contract.md` con el ingeniero de la app de conductor para que integre las llamadas a los nuevos endpoints.
