# Guía de Implementación del Backend para Stripe Wallet (Conectores de Conductor)

Esta guía detalla el diseño arquitectónico y el código de referencia para la función AWS Lambda encargada de gestionar la **Billetera del Conductor (Stripe Connect)** en la plataforma **Go Deluxe**.

---

## 📡 1. Arquitectura de Integración (Stripe Connect Express)

El flujo de dinero e información entre el Conductor, nuestro Backend y Stripe se realiza bajo la siguiente arquitectura:

```mermaid
sequenceDiagram
    participant Driver as App Conductor
    participant API as API Gateway / Lambda
    participant DB as DynamoDB / Cognito
    participant Stripe as Stripe API

    Note over Driver, Stripe: Flujo 1: Vinculación (Onboarding)
    Driver->>API: POST /wallet/onboard (Token JWT)
    API->>DB: ¿Tiene stripeAccountId?
    alt No tiene cuenta
        API->>Stripe: POST /v1/accounts (Crear Cuenta Express)
        Stripe-->>API: Retorna acct_1234
        API->>DB: Guardar stripeAccountId en Perfil del Conductor
    end
    API->>Stripe: POST /v1/account_links (Generar Link de Registro)
    Stripe-->>API: URL de Onboarding (Vence en 5 mins)
    API-->>Driver: Retorna { url }
    Driver->>Driver: Abre Navegador para Completar Registro

    Note over Driver, Stripe: Flujo 2: Consulta de Saldo e Ingresos
    Driver->>API: GET /wallet/balance (Token JWT)
    API->>DB: Consultar stripeAccountId
    API->>Stripe: GET /v1/balance (Header: Stripe-Account)
    Stripe-->>API: Saldo Disponible y Pendiente (MXN)
    API-->>Driver: Retorna WalletBalance {}

    Note over Driver, Stripe: Flujo 3: Retiro de Fondos (Payout)
    Driver->>API: POST /wallet/payout { amountCents }
    API->>DB: Consultar stripeAccountId
    API->>Stripe: POST /v1/payouts (Header: Stripe-Account)
    Stripe-->>API: Confirmación de Retiro
    API-->>Driver: Retorna WalletPayout {}
```

---

## 💻 2. Código de Referencia para la Función Lambda (`index.mjs`)

El siguiente código está diseñado con la misma estructura y patrones del backend de Stripe existente en tu proyecto (resolución SSM, verificación JWT de Cognito, y peticiones HTTP fetch puras sin dependencias externas pesadas).

```javascript
/**
 * Lambda: goDeluxe-driverWalletService
 * Maneja el balance, historial, onboarding y retiros (Stripe Connect) para conductores.
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";

// Inicializar clientes de AWS
const ddbClient = new DynamoDBClient({});
const ddb = DynamoDBDocumentClient.from(ddbClient);

// Variables de entorno de Stripe y Cognito (Soportan resolución SSM en runtime)
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
const STRIPE_API_VERSION = process.env.STRIPE_API_VERSION ?? "2024-06-20";
const DYNAMODB_TABLE_DRIVERS = process.env.DYNAMODB_TABLE_DRIVERS ?? "Drivers-Profile-Table";

// Helper para responder en formato JSON con CORS habilitado
const response = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization"
  },
  body: JSON.stringify(body)
});

// Helper genérico para peticiones a la API de Stripe
const stripeRequest = async (url, options = {}) => {
  const stripeHeaders = {
    "Authorization": `Bearer ${STRIPE_SECRET_KEY}`,
    "Stripe-Version": STRIPE_API_VERSION,
    ...options.headers
  };
  
  const res = await fetch(url, { ...options, headers: stripeHeaders });
  const text = await res.text();
  
  if (!res.ok) {
    throw new Error(text || `Stripe API error (${res.status})`);
  }
  return JSON.parse(text);
};

// ─── Helpers de Base de Datos ──────────────────────────────────────────────────

/** Recupera el ID de cuenta Stripe Connect del conductor desde DynamoDB */
async function getDriverStripeAccountId(userId) {
  try {
    const result = await ddb.send(new GetCommand({
      TableName: DYNAMODB_TABLE_DRIVERS,
      Key: { userId }
    }));
    return result.Item?.stripeAccountId || null;
  } catch (err) {
    console.error("Error consultando DynamoDB:", err);
    return null;
  }
}

/** Guarda el ID de cuenta Stripe Connect en DynamoDB */
async function saveDriverStripeAccountId(userId, stripeAccountId) {
  try {
    await ddb.send(new UpdateCommand({
      TableName: DYNAMODB_TABLE_DRIVERS,
      Key: { userId },
      UpdateExpression: "SET stripeAccountId = :stripeAccountId",
      ExpressionAttributeValues: { ":stripeAccountId": stripeAccountId }
    }));
    return true;
  } catch (err) {
    console.error("Error actualizando DynamoDB:", err);
    return false;
  }
}

// ─── Controladores del Servicio de Wallet ──────────────────────────────────────

/** GET /wallet/account - Obtiene los detalles de la cuenta vinculada */
async function handleGetAccount(stripeAccountId) {
  if (!stripeAccountId) {
    return response(200, {
      status: "NOT_CONNECTED",
      chargesEnabled: false,
      payoutsEnabled: false
    });
  }

  const account = await stripeRequest(`https://api.stripe.com/v1/accounts/${stripeAccountId}`);
  
  // Buscar datos del banco vinculado (si existe)
  const defaultBank = account.external_accounts?.data?.find(acc => acc.object === "bank_account") || null;
  
  return response(200, {
    status: account.details_submitted ? (account.payouts_enabled ? "ACTIVE" : "PENDING_VERIFICATION") : "NOT_CONNECTED",
    accountId: account.id,
    chargesEnabled: account.charges_enabled,
    payoutsEnabled: account.payouts_enabled,
    requirements: account.requirements?.currently_due || [],
    bankLast4: defaultBank?.last4 || null,
    bankName: defaultBank?.bank_name || null
  });
}

/** POST /wallet/onboard - Inicia o retoma el onboarding Express */
async function handleOnboard(userId, email, body) {
  const returnUrl = body.return_url ?? "godeluxe://wallet";
  const refreshUrl = body.refresh_url ?? "godeluxe://wallet/refresh";
  
  let stripeAccountId = await getDriverStripeAccountId(userId);
  
  // Crear cuenta si no existe una
  if (!stripeAccountId) {
    const newAccount = await stripeRequest("https://api.stripe.com/v1/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        "type": "express",
        "country": "MX",
        "business_type": "individual",
        "capabilities[transfers][requested]": "true",
        "individual[email]": email
      })
    });
    
    stripeAccountId = newAccount.id;
    await saveDriverStripeAccountId(userId, stripeAccountId);
  }

  // Generar link de onboarding
  const link = await stripeRequest("https://api.stripe.com/v1/account_links", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      "account": stripeAccountId,
      "refresh_url": refreshUrl,
      "return_url": returnUrl,
      "type": "account_onboarding"
    })
  });

  return response(200, {
    url: link.url,
    expiresAt: new Date(link.expires_at * 1000).toISOString()
  });
}

/** GET /wallet/balance - Consulta saldo actual del conductor */
async function handleGetBalance(stripeAccountId) {
  if (!stripeAccountId) {
    return response(400, { error: "Driver has not connected a Stripe account" });
  }

  const balance = await stripeRequest("https://api.stripe.com/v1/balance", {
    headers: { "Stripe-Account": stripeAccountId }
  });

  const availableMxn = balance.available.find(b => b.currency === "mxn")?.amount ?? 0;
  const pendingMxn = balance.pending.find(b => b.currency === "mxn")?.amount ?? 0;

  return response(200, {
    available: availableMxn,
    pending: pendingMxn,
    currency: "mxn",
    lastUpdated: new Date().toISOString()
  });
}

/** GET /wallet/transactions - Listar retiros (payouts) y transferencias */
async function handleGetTransactions(stripeAccountId, queryParams) {
  if (!stripeAccountId) {
    return response(400, { error: "Driver has not connected a Stripe account" });
  }

  const limit = queryParams.limit ?? "10";
  const startingAfter = queryParams.starting_after ?? "";

  const params = new URLSearchParams({ limit });
  if (startingAfter) params.set("starting_after", startingAfter);

  // Consultar historial de payouts (retiros a banco)
  const payouts = await stripeRequest(`https://api.stripe.com/v1/payouts?${params.toString()}`, {
    headers: { "Stripe-Account": stripeAccountId }
  });

  // Mapear los payouts al formato de WalletTransaction
  const mapped = (payouts.data ?? []).map(p => ({
    id: p.id,
    type: "PAYOUT",
    status: p.status === "paid" ? "COMPLETED" : (p.status === "failed" ? "FAILED" : "PENDING"),
    amount: -p.amount, // Valor negativo representa egreso de la wallet
    net: -p.amount,
    fee: 0,
    description: `Retiro a cuenta bancaria (• ${p.bank_account?.last4 ?? "Banco"})`,
    createdAt: new Date(p.created * 1000).toISOString()
  }));

  return response(200, mapped);
}

/** POST /wallet/payout - Retirar saldo disponible al banco vinculado */
async function handleCreatePayout(stripeAccountId, body) {
  if (!stripeAccountId) {
    return response(400, { error: "Driver has not connected a Stripe account" });
  }

  let amountCents = body.amount ?? 0;

  // Si amount es 0, retirar todo el saldo disponible actual
  if (amountCents === 0) {
    const balance = await stripeRequest("https://api.stripe.com/v1/balance", {
      headers: { "Stripe-Account": stripeAccountId }
    });
    amountCents = balance.available.find(b => b.currency === "mxn")?.amount ?? 0;
  }

  if (amountCents <= 0) {
    return response(400, { error: "No available balance to payout" });
  }

  // Ejecutar el Payout directo en la cuenta de Stripe Connect
  const payout = await stripeRequest("https://api.stripe.com/v1/payouts", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Account": stripeAccountId
    },
    body: new URLSearchParams({
      amount: String(amountCents),
      currency: "mxn"
    })
  });

  return response(200, {
    id: payout.id,
    amount: payout.amount,
    status: payout.status === "paid" ? "PAID" : "PENDING",
    arrivalDate: new Date(payout.arrival_date * 1000).toISOString(),
    bankLast4: payout.bank_account?.last4 ?? "",
    createdAt: new Date(payout.created * 1000).toISOString()
  });
}

// ─── Handler Principal ─────────────────────────────────────────────────────────

export const handler = async (event) => {
  const method = event.requestContext?.http?.method;
  const path = event.requestContext?.http?.path;

  // 1. Manejo de Preflight CORS (OPTIONS)
  if (method === "OPTIONS") {
    return response(204, {});
  }

  // 2. Extraer y Validar JWT
  const authHeader = event.headers?.authorization ?? event.headers?.Authorization;
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
    return response(401, { error: "Missing or invalid authorization header" });
  }
  const token = authHeader.slice(7).trim();

  // NOTA: Implementar validación de CognitoJWT aquí (igual a tu lambda de pasajero)
  let userSub, userEmail;
  try {
    // Simulado: Reemplazar con tu verifier de Cognito de pasajero
    // const payload = await verifier.verify(token);
    // userSub = payload.sub; userEmail = payload.email;
    userSub = "mock-driver-sub-id"; // Reemplazar con datos reales decodificados
    userEmail = "driver@godeluxe.mx";
  } catch (err) {
    return response(401, { error: "Invalid token credentials" });
  }

  // 3. Resolver Cuenta de Stripe vinculada
  const stripeAccountId = await getDriverStripeAccountId(userSub);

  // 4. Enrutamiento del Endpoint
  try {
    const requestBody = event.body ? JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf-8") : event.body) : {};

    if (path === "/wallet/account" && method === "GET") {
      return await handleGetAccount(stripeAccountId);
    }
    if (path === "/wallet/onboard" && method === "POST") {
      return await handleOnboard(userSub, userEmail, requestBody);
    }
    if (path === "/wallet/balance" && method === "GET") {
      return await handleGetBalance(stripeAccountId);
    }
    if (path === "/wallet/transactions" && method === "GET") {
      return await handleGetTransactions(stripeAccountId, event.queryStringParameters ?? {});
    }
    if (path === "/wallet/payout" && method === "POST") {
      return await handleCreatePayout(stripeAccountId, requestBody);
    }

    return response(404, { error: `Endpoint not found: ${method} ${path}` });
  } catch (error) {
    console.error("Internal handler error:", error);
    return response(500, { error: error.message || "Internal server error" });
  }
};
```

---

## 🛠️ 3. Activación en el Cliente (App Conductor)

Una vez que despliegues esta función en tu API Gateway bajo la URL base (definida en `API_BASE_URL`), realiza los siguientes cambios en tu código frontend:

1. **En `src/services/walletService.ts`**:
   - Asegúrate de configurar la constante `API_BASE_URL` apuntando a tu endpoint real.

2. **En `src/screens/WalletScreen.tsx`**:
   - Reemplaza el estado simulado de `stripeAccount` en las líneas **195-199** con una consulta real a la API:
   ```typescript
   const [stripeAccount, setStripeAccount] = useState<StripeConnectAccount | null>(null);

   // Cargar en el fetch/load inicial:
   const acc = await fetchStripeAccount(driverToken!);
   setStripeAccount(acc);
   ```
   - Descomenta las llamadas a `generateOnboardingLink` en `handleStripeOnboard` y `requestPayout` en `handlePayout`.
