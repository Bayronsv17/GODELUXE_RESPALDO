# Contrato API — App de Conductor (Stripe Connect Payouts)

## Resumen

Este documento describe los endpoints REST y queries GraphQL que la app de conductor
debe consumir para integrar Stripe Connect payouts.

**Modelo de Payouts:**
- El dinero de cada viaje se **acumula** en el saldo pendiente del conductor
- Cada **lunes a las 00:00 UTC** se procesan los payouts de la semana anterior
- Se descuenta la **comisión de plataforma (12%)** antes de transferir
- El conductor puede ver su **saldo acumulado en tiempo real**

La app de conductor necesita:

1. Verificar si el conductor tiene cuenta Stripe Connect
2. Completar el onboarding de Stripe (KYC)
3. Consultar saldo acumulado (tiempo real)
4. Consultar historial de payouts

## Arquitectura

```
App Pasajero                    Backend (Lambda + AppSync)              App Conductor
     |                                  |                                    |
     |-- create PaymentIntent --------->|                                    |
     |-- capture PaymentIntent -------->|                                    |
     |                                  |-- acumular en pendingPayoutCents   |
     |                                  |                                    |
     |                                  |<-- getDriverBalance --------------|
     |                                  |<-- listDriverPayouts -------------|
     |                                  |                                    |
     |                      [Cada Lunes 00:00 UTC]                          |
     |                                  |                                    |
     |                                  |-- processWeeklyPayouts Lambda      |
     |                                  |-- crea transfers en Stripe         |
     |                                  |-- webhook payout.paid ------------>|
```

## Ciclo de Payouts

- **Periodo de acumulación**: Lunes 00:00 UTC a Domingo 23:59 UTC
- **Procesamiento**: Lunes 00:00 UTC
- **Comisión de plataforma**: 12% (se descuenta antes de transferir)
- **Moneda**: MXN

**Ejemplo:**
- Viaje del miércoles: $100 MXN → conductor recibe $88 MXN (después de comisión)
- Viaje del viernes: $200 MXN → conductor recibe $176 MXN
- **Total acumulado**: $264 MXN
- **El lunes se transfiere**: $264 MXN a la cuenta bancaria del conductor

El conductor ve el saldo acumulado en tiempo real, pero el dinero solo se transfiere
una vez por semana.

## Endpoint Base

Todos los endpoints REST usan la misma URL:

```
CREATE_PAYMENT_INTENT_URL=<Lambda Function URL>
```

Autenticacion: `Authorization: Bearer <Cognito JWT token>`

---

## 1. Verificar Estado de Cuenta Stripe

### Via GraphQL (recomendado para polling)

```graphql
query GetProviderStripeStatus($userId: ID!) {
  listProviders(filter: { userId: { eq: $userId } }, limit: 1) {
    items {
      id
      stripeAccountId
      stripeAccountStatus
      stripeChargesEnabled
      stripePayoutsEnabled
      stripeDetailsSubmitted
      stripeExternalAccountLast4
      stripeOnboardingCompletedAt
    }
  }
}
```

### Respuesta

```json
{
  "data": {
    "listProviders": {
      "items": [{
        "id": "provider_123",
        "stripeAccountId": "acct_1234567890",
        "stripeAccountStatus": "ACTIVE",
        "stripeChargesEnabled": true,
        "stripePayoutsEnabled": true,
        "stripeDetailsSubmitted": true,
        "stripeExternalAccountLast4": "6789",
        "stripeOnboardingCompletedAt": "2026-06-10T15:30:00Z"
      }]
    }
  }
}
```

### Estados posibles de `stripeAccountStatus`

| Status | Descripcion |
|--------|-------------|
| `null` | No tiene cuenta Stripe. Necesita onboarding. |
| `PENDING_VERIFICATION` | Cuenta creada, formulario KYC no completado. |
| `VERIFIED` | KYC completado, esperando aprobacion de Stripe. |
| `ACTIVE` | Cuenta activa, puede recibir transfers y payouts. |

### Logica en la app

```typescript
const provider = result.data.listProviders.items[0];

if (!provider?.stripeAccountId) {
  // Paso 1: Iniciar onboarding
  return { needsOnboarding: true };
}

if (provider.stripeAccountStatus === 'PENDING_VERIFICATION') {
  // Paso 2: Completar formulario KYC
  return { needsKycCompletion: true };
}

if (provider.stripeAccountStatus === 'VERIFIED') {
  // Esperando aprobacion de Stripe
  return { pendingApproval: true };
}

if (provider.stripeAccountStatus === 'ACTIVE' && provider.stripeChargesEnabled) {
  // Todo listo
  return { ready: true };
}
```

---

## 2. Iniciar Onboarding de Stripe Connect

### REST

```
POST /payments/intents
Authorization: Bearer <token>
Content-Type: application/json

{
  "action": "createConnectAccount",
  "providerId": "provider_123",
  "email": "conductor@example.com",
  "country": "MX"
}
```

### Respuesta exitosa

```json
{
  "accountId": "acct_1234567890",
  "accountLink": "https://connect.stripe.com/setup/s/xxxxx",
  "accountStatus": "PENDING_VERIFICATION",
  "chargesEnabled": false,
  "payoutsEnabled": false,
  "detailsSubmitted": false
}
```

### Respuesta si ya tiene cuenta

```json
{
  "accountId": "acct_1234567890",
  "accountStatus": "ACTIVE",
  "chargesEnabled": true,
  "payoutsEnabled": true,
  "detailsSubmitted": true,
  "externalAccountLast4": "6789"
}
```

### Flujo en la app

```typescript
const startOnboarding = async (providerId: string, email: string) => {
  const response = await fetch(CREATE_PAYMENT_INTENT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: 'createConnectAccount',
      providerId,
      email,
      country: 'MX',
    }),
  });

  const data = await response.json();

  if (data.accountLink) {
    // Abrir link de Stripe en WebView o navegador
    await WebBrowser.openBrowserAsync(data.accountLink, {
      scheme: 'godeluxe',
    });
    // Stripe redirigira a godeluxe://stripe-onboarding/return
    // Despues del redirect, hacer polling del estado via GraphQL
  }
};
```

### Deep links de retorno

Stripe redirige al conductor a estos URLs despues de completar el formulario:

| URL | Significado |
|-----|-------------|
| `godeluxe://stripe-onboarding/return` | Conductor termino el formulario exitosamente |
| `godeluxe://stripe-onboarding/refresh` | Conductor necesita reintentar (link expiro) |

Despues del return, verificar estado via GraphQL (puede tomar unos segundos para que el webhook actualice el Provider).

---

## 3. Consultar Saldo Disponible

### REST

```
POST /payments/intents
Authorization: Bearer <token>
Content-Type: application/json

{
  "action": "getDriverBalance"
}
```

Tambien acepta `providerId` si se necesita consultar para otro conductor (admin):

```json
{
  "action": "getDriverBalance",
  "providerId": "provider_123"
}
```

### Respuesta

```json
{
  "accumulated": {
    "amount": 26400,
    "currency": "MXN",
    "nextPayoutDate": "2026-06-16T00:00:00Z"
  },
  "available": [
    {
      "amount": 150000,
      "currency": "MXN",
      "sourceTypes": {
        "cardPayments": 150000
      }
    }
  ],
  "pending": [
    {
      "amount": 50000,
      "currency": "MXN",
      "arrivalBlockDate": "2026-06-15T00:00:00Z"
    }
  ]
}
```

### Campos

| Campo | Tipo | Descripcion |
|-------|------|-------------|
| `accumulated.amount` | number | **Saldo acumulado local** (pendiente de payout semanal) en centavos |
| `accumulated.currency` | string | Moneda (MXN) |
| `accumulated.nextPayoutDate` | string | Fecha del próximo payout (lunes 00:00 UTC) |
| `available[].amount` | number | Saldo en cuenta de Stripe (ya transferido) en centavos |
| `available[].currency` | string | Moneda (MXN) |
| `pending[].amount` | number | Saldo en tránsito de Stripe en centavos |
| `pending[].arrivalBlockDate` | string | Fecha estimada de disponibilidad |

### Nota sobre amounts

Los amounts estan en **centavos**. Para mostrar al conductor:

```typescript
const formatCurrency = (cents: number): string => {
  return `$${(cents / 100).toFixed(2)} MXN`;
};

// 26400 centavos = $264.00 MXN
```

### Importancia de `accumulated`

El campo `accumulated` es el **saldo en tiempo real** que el conductor ha ganado
pero aún no se ha transferido. Este es el valor principal que debe mostrar la app
al conductor como "Saldo pendiente".

- Se actualiza después de cada viaje completado
- Se resetea a 0 cada lunes cuando se procesa el payout semanal
- La comisión de plataforma (12%) se descuenta al momento de transferir, no al acumular

### Campos

| Campo | Tipo | Descripcion |
|-------|------|-------------|
| `available[].amount` | number | Monto en centavos disponible para payout inmediato |
| `available[].currency` | string | Moneda (MXN) |
| `pending[].amount` | number | Monto en centavos pendiente (en camino al banco) |
| `pending[].arrivalBlockDate` | string | Fecha estimada de disponibilidad |

### Nota sobre amounts

Los amounts estan en **centavos**. Para mostrar al conductor:

```typescript
const formatCurrency = (cents: number): string => {
  return `$${(cents / 100).toFixed(2)} MXN`;
};

// 150000 centavos = $1,500.00 MXN
```

---

## 4. Historial de Payouts

### REST

```
POST /payments/intents
Authorization: Bearer <token>
Content-Type: application/json

{
  "action": "listDriverPayouts",
  "limit": 20
}
```

Paginacion:

```json
{
  "action": "listDriverPayouts",
  "limit": 20,
  "startingAfter": "po_ultimo_payout_id"
}
```

### Respuesta

```json
{
  "payouts": [
    {
      "id": "po_123",
      "amount": 200000,
      "currency": "MXN",
      "status": "PAID",
      "arrivalDate": "2026-06-10T00:00:00Z",
      "createdAt": "2026-06-08T15:30:00Z",
      "failureCode": null,
      "failureMessage": null
    },
    {
      "id": "po_124",
      "amount": 150000,
      "currency": "MXN",
      "status": "FAILED",
      "arrivalDate": "2026-06-12T00:00:00Z",
      "createdAt": "2026-06-10T10:00:00Z",
      "failureCode": "account_closed",
      "failureMessage": "La cuenta bancaria destino esta cerrada."
    }
  ],
  "hasMore": true
}
```

### Estados de payout

| Status | Descripcion |
|--------|-------------|
| `PENDING` | Transfer creada, esperando procesamiento |
| `IN_TRANSIT` | En camino a la cuenta bancaria |
| `PAID` | Depositado en la cuenta bancaria |
| `FAILED` | Fallo el deposito. Ver `failureCode` y `failureMessage`. |
| `CANCELED` | Cancelado |

---

## 5. Suscripciones GraphQL (Tiempo Real)

### Suscripcion: Actualizacion de Payout

```graphql
subscription OnPayoutUpdated($providerUserId: ID!) {
  onUpdatePayout(filter: { providerUserId: { eq: $providerUserId } }) {
    id
    providerUserId
    orderId
    transferId
    payoutId
    destinationAccountId
    amountCents
    currency
    status
    failureCode
    failureReason
    scheduledAt
    paidAt
  }
}
```

### Suscripcion: Actualizacion de estado Stripe del Provider

```graphql
subscription OnProviderStripeUpdated($userId: ID!) {
  onUpdateProvider(filter: { userId: { eq: $userId } }) {
    id
    stripeAccountId
    stripeAccountStatus
    stripeChargesEnabled
    stripePayoutsEnabled
    stripeDetailsSubmitted
    stripeExternalAccountLast4
    stripeOnboardingCompletedAt
    pendingPayoutCents
    lastPayoutAt
    totalEarningsCents
  }
}
```

### Uso recomendado

```typescript
// Suscribirse a cambios de payout
const payoutSubscription = API.graphql({
  query: onPayoutUpdated,
  variables: { providerUserId: userId },
  authMode: AuthMode.USER_POOL,
}).subscribe({
  next: (event) => {
    const payout = event.data.onUpdatePayout;
    if (payout.status === 'PAID') {
      // Notificar al conductor que su pago fue depositado
      showNotification('Tu pago de $' + formatCurrency(payout.amountCents) + ' fue depositado');
    }
    if (payout.status === 'FAILED') {
      showNotification('Error en tu pago: ' + (payout.failureReason ?? 'Contacta soporte'));
    }
  },
});
```

---

## 6. Manejo de Errores

### Codigos de error REST

| Error | Code | Accion |
|-------|------|--------|
| `Driver has no Stripe Connect account` | `STRIPE_ACCOUNT_NOT_FOUND` | Iniciar onboarding |
| `Driver Stripe account cannot receive transfers` | `STRIPE_CHARGES_DISABLED` | Mostrar mensaje de cuenta restringida |
| `Provider not found` | - | Verificar que el conductor esta registrado |
| `email is required` | - | Solicitar email al conductor |

### Respuesta de error

```json
{
  "statusCode": 400,
  "body": {
    "error": "Driver has no Stripe Connect account",
    "code": "STRIPE_ACCOUNT_NOT_FOUND"
  }
}
```

### Logica de manejo

```typescript
const handleApiError = (error: ApiError) => {
  switch (error.code) {
    case 'STRIPE_ACCOUNT_NOT_FOUND':
      navigation.navigate('StripeOnboarding');
      break;
    case 'STRIPE_CHARGES_DISABLED':
      navigation.navigate('AccountRestricted', {
        message: 'Tu cuenta Stripe esta restringida. Contacta soporte.',
      });
      break;
    default:
      showErrorToast(error.message);
  }
};
```

---

## 7. Campos del Provider en GraphQL Schema

Estos son los campos que se agregaron al modelo `Provider`:

### Stripe Connect

| Campo | Tipo | Descripcion |
|-------|------|-------------|
| `stripeAccountId` | `String` | ID de cuenta Stripe Connect (`acct_xxx`) |
| `stripeAccountStatus` | `String` | `PENDING_VERIFICATION`, `VERIFIED`, `ACTIVE` |
| `stripeChargesEnabled` | `Boolean` | Puede recibir transfers |
| `stripePayoutsEnabled` | `Boolean` | Puede recibir payouts a banco |
| `stripeDetailsSubmitted` | `Boolean` | Completo formulario KYC |
| `stripeExternalAccountLast4` | `String` | Ultimos 4 digitos de cuenta bancaria |
| `stripeOnboardingCompletedAt` | `AWSDateTime` | Timestamp de completado |

### Payouts Semanales

| Campo | Tipo | Descripcion |
|-------|------|-------------|
| `pendingPayoutCents` | `Int` | **Saldo acumulado pendiente** de payout semanal (en centavos) |
| `lastPayoutAt` | `AWSDateTime` | Fecha del último payout procesado |
| `totalEarningsCents` | `Int` | Total ganado históricamente (después de comisión) |

**Nota:** `pendingPayoutCents` se actualiza después de cada viaje y se resetea a 0
cada lunes cuando se procesa el payout semanal.

---

## 8. Modelo Payout en GraphQL Schema

```graphql
type Payout @model @auth(rules: [
  { allow: publicApiKey },
  { allow: authenticated }
]) {
  id: ID!
  providerUserId: ID!
  orderId: ID
  transferId: String
  payoutId: String
  destinationAccountId: String
  amountCents: Int!
  currency: String!
  status: PayoutChannelStatus!
  failureCode: String
  failureReason: String
  scheduledAt: AWSDateTime
  paidAt: AWSDateTime
}

enum PayoutChannelStatus {
  NOT_REQUESTED
  PENDING
  IN_TRANSIT
  PAID
  FAILED
  CANCELED
}
```

---

## 9. Ejemplo Completo: Flujo de Onboarding

```typescript
import { API, graphqlOperation, AuthMode } from 'aws-amplify';
import * as WebBrowser from 'expo-web-browser';

const CREATE_PAYMENT_INTENT_URL = process.env.CREATE_PAYMENT_INTENT_URL;

class StripeConnectService {
  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  async checkStatus(userId: string): Promise<StripeStatus> {
    const result = await API.graphql({
      query: `query GetProvider($userId: ID!) {
        listProviders(filter: { userId: { eq: $userId } }, limit: 1) {
          items {
            id
            stripeAccountId
            stripeAccountStatus
            stripeChargesEnabled
            stripePayoutsEnabled
            stripeDetailsSubmitted
            stripeExternalAccountLast4
          }
        }
      }`,
      variables: { userId },
      authMode: AuthMode.USER_POOL,
    }) as any;

    const provider = result.data.listProviders.items[0];
    if (!provider) return { state: 'NO_PROVIDER' };
    if (!provider.stripeAccountId) return { state: 'NEEDS_ONBOARDING', providerId: provider.id };
    if (!provider.stripeChargesEnabled) return { state: 'PENDING_ACTIVATION', providerId: provider.id };
    return { state: 'READY', providerId: provider.id, last4: provider.stripeExternalAccountLast4 };
  }

  async startOnboarding(providerId: string, email: string): Promise<string> {
    const response = await fetch(CREATE_PAYMENT_INTENT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.token}`,
      },
      body: JSON.stringify({
        action: 'createConnectAccount',
        providerId,
        email,
        country: 'MX',
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error ?? 'Failed to create Connect account');
    }

    if (data.accountLink) {
      await WebBrowser.openBrowserAsync(data.accountLink, {
        scheme: 'godeluxe',
      });
    }

    return data.accountId;
  }

  async getBalance(): Promise<Balance> {
    const response = await fetch(CREATE_PAYMENT_INTENT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.token}`,
      },
      body: JSON.stringify({
        action: 'getDriverBalance',
      }),
    });

    return response.json();
  }

  async listPayouts(limit = 20, startingAfter?: string): Promise<PayoutList> {
    const response = await fetch(CREATE_PAYMENT_INTENT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.token}`,
      },
      body: JSON.stringify({
        action: 'listDriverPayouts',
        limit,
        startingAfter,
      }),
    });

    return response.json();
  }
}
```

---

## 10. Consideraciones Importantes

1. **Los transfers se crean automáticamente cada lunes.** La app de conductor NO necesita llamar `createTransfer`. Solo necesita consultar saldo y historial.

2. **El saldo se acumula durante la semana.** Después de cada viaje, el `pendingPayoutCents` del conductor aumenta. El lunes a las 00:00 UTC se procesa el payout y se resetea a 0.

3. **La comisión de plataforma se descuenta al transferir.** El conductor ve el saldo bruto acumulado, pero al momento de transferir se descuenta el 12% de comisión.

4. **El onboarding es un solo uso.** Una vez que el conductor completa el formulario KYC, no necesita repetirlo. Solo verificar el estado periodicamente.

5. **Webhooks actualizan el estado.** Cuando Stripe aprueba la cuenta del conductor, un webhook actualiza el Provider automaticamente. La app puede hacer polling via GraphQL o usar subscriptions.

6. **Payouts van a la cuenta bancaria del conductor.** Stripe maneja el schedule de payouts (generalmente cada 2 dias habiles). El `arrivalBlockDate` en el balance indica cuando estara disponible.

7. **Si un conductor no tiene Stripe Connect**, su saldo se queda acumulado indefinidamente. La app debe notificar al conductor que complete el onboarding para poder recibir sus pagos.

8. **Manejo de fallos.** Si un payout falla (cuenta bancaria incorrecta, etc.), el estado cambia a `FAILED` con `failureCode` y `failureReason`. La app debe notificar al conductor.

---

## Contacto

Para dudas sobre la integracion, contactar al equipo de backend.