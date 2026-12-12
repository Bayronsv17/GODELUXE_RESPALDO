/**
 * amplifyDataService — Todas las operaciones via raw client.graphql()
 * para evitar que Amplify valide contra el model_introspection local.
 */
import { generateClient } from 'aws-amplify/data';
import { fetchAuthSession, getCurrentUser } from 'aws-amplify/auth';
import { AMPLIFY_DATA_URL, AMPLIFY_DATA_API_KEY } from '@env';
import { deriveKey, encryptMessage, decryptMessage } from './chatCryptoService';
import { getAuthenticatedUserWithOptions, getAuthBearerToken } from './authService';

const AUTH_MODE = 'userPool' as const;

const isTripsDebugEnabled = (): boolean => {
  if (typeof __DEV__ !== 'undefined' && __DEV__) return true;
  const env = (process.env as { EXPO_PUBLIC_DEBUG_TRIPS?: string } | undefined)?.EXPO_PUBLIC_DEBUG_TRIPS;
  return env === '1' || env === 'true';
};

// Campos básicos - siempre disponibles
const ORDER_FIELDS = `
  id userId status type
  fareTotal distance
  originLatitude originLongitude
  destLatitude destLongitude
  originAddress destAddress
  preferences scheduledFor
  carId
  providerRating providerComment providerReviewedAt
  createdAt updatedAt
`;

// Campos mínimos para polling de estado — resistentes a mismatches de schema
const STATUS_POLL_FIELDS = `id status carId updatedAt`;

// Campos de historial — incluye campos de pago existentes en schema desplegado
const HISTORY_ORDER_FIELDS = `
  ${ORDER_FIELDS}
  paymentIntentId paymentStatus currency tipAmount
  passengerRating passengerComment passengerReviewedAt
  providerRating providerComment providerReviewedAt
`;

const RECENT_TRIP_ORDER_FIELDS = `
  id userId status
  createdAt updatedAt
  originLatitude originLongitude
  destLatitude destLongitude
  originAddress destAddress
  passengerRating
  tipAmount
`;

const CAR_FIELDS = `
  id type latitude longitude heading isActive userId orderID
  user {
    username
  }
`;

const CAR_POSITION_FIELDS = `
  id
  latitude
  longitude
  heading
`;

const PROVIDER_FIELDS = `
  id
  username
  email
  vehicleModel
  vehiclePlate
  vehicleTier
  earningsMultiplier
  profilePhotoUri
  userId
`;

const MESSAGE_FIELDS = `
  id
  orderId
  senderId
  senderRole
  content
  iv
  createdAt
  updatedAt
`;

// ─── Tipos ────────────────────────────────────────────────────────────────────

export interface CarUser {
  username: string;
}

export interface Provider {
  id: string;
  username: string;
  email: string | null;
  vehicleModel: string | null;
  vehiclePlate: string | null;
  vehicleTier: string | null;
  earningsMultiplier: number | null;
  profilePhotoUri: string | null;
  userId: string;
}

export interface Car {
  id: string;
  type: string;
  latitude: number | null;
  longitude: number | null;
  heading: number | null;
  isActive: boolean;
  userId: string;
  orderID: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  user?: CarUser | null;
}

export interface Order {
  id: string;
  userId: string;
  status: OrderStatus;
  type: string;
  fareTotal: number;
  baseFare: number;
  multiplierApplied: number;
  distance: number;
  passengerUsername: string;
  preferences: string[] | null;
  scheduledFor?: string | null;
  lockedAt?: string | null;
  originAddress: string | null;
  destAddress: string | null;
  originDisplayName: string | null;
  destDisplayName: string | null;
  originLatitude: number;
  originLongitude: number;
  destLatitude: number;
  destLongitude: number;
  carId: string | null;
  createdAt: string | null;
  createdAtKey?: string | null;
  updatedAt: string;
  passengerRating?: number | null;
  passengerComment?: string | null;
  passengerReviewedAt?: string | null;
  providerRating?: number | null;
  providerComment?: string | null;
  providerReviewedAt?: string | null;
  tipAmount?: number | null;
  paymentProvider?: string | null;
  paymentIntentId?: string | null;
  paymentStatus?: PaymentStatus | null;
  currency?: string | null;
  amountAuthorizedCents?: number | null;
  amountCapturedCents?: number | null;
  platformFeeAmountCents?: number | null;
  providerEarningsAmountCents?: number | null;
  transferId?: string | null;
  payoutStatus?: PayoutStatus | null;
  payoutId?: string | null;
  refundAmountCents?: number | null;
  refundStatus?: RefundStatus | null;
  paymentCapturedAt?: string | null;
  car?: Pick<Car, 'id' | 'latitude' | 'longitude' | 'heading' | 'user'> | null;
}

export type MessageSenderRole = 'PASSENGER' | 'DRIVER' | 'PROVIDER';

export interface Message {
  id: string;
  orderId?: string | null;
  orderID?: string | null;
  senderId?: string | null;
  senderRole: MessageSenderRole;
  content: string;
  iv: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMessageParams {
  orderId: string;
  senderId: string;
  senderRole: MessageSenderRole;
  content: string;
  iv: string;
}

export interface SendPassengerMessageParams {
  orderId: string;
  text: string;
  senderRole?: MessageSenderRole;
}

export interface DecryptedOrderMessage extends Message {
  plaintext: string;
}

export interface TrustedContactSnapshot {
  name: string;
  phone: string;
}

interface AdminNotificationRecord {
  id: string;
  type: string;
  title: string;
  message: string;
  status: string;
  userId?: string | null;
  createdAt?: string | null;
}

interface CreateAdminNotificationInput {
  type: string;
  title: string;
  message: string;
  status: string;
  userId?: string;
  providerId?: string;
}

export interface CreateSupportIncidentInput {
  title: string;
  details: string;
  orderId?: string;
  locationSummary?: string;
}

export interface SupportIncident {
  id: string;
  title: string;
  status: string;
  details: string;
  createdAt: string | null;
}

export type OrderStatus =
  | 'SCHEDULED'
  | 'PENDING'
  | 'ACCEPTED'
  | 'ARRIVED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export type PaymentStatus =
  | 'REQUIRES_PAYMENT_METHOD'
  | 'REQUIRES_ACTION'
  | 'AUTHORIZED'
  | 'CAPTURED'
  | 'FAILED'
  | 'CANCELED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED';

export type PayoutStatus =
  | 'NOT_REQUESTED'
  | 'PENDING'
  | 'IN_TRANSIT'
  | 'PAID'
  | 'FAILED';

export type RefundStatus =
  | 'NONE'
  | 'PENDING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'PARTIAL';

export type PaymentTransactionType =
  | 'PAYMENT_INTENT_CREATED'
  | 'PAYMENT_AUTHORIZED'
  | 'PAYMENT_CAPTURED'
  | 'PAYMENT_FAILED'
  | 'REFUND_CREATED'
  | 'REFUND_SUCCEEDED'
  | 'REFUND_FAILED'
  | 'DISPUTE_OPENED'
  | 'DISPUTE_CLOSED'
  | 'TRANSFER_CREATED'
  | 'PAYOUT_CREATED'
  | 'PAYOUT_PAID'
  | 'PAYOUT_FAILED';

export type LedgerEntryType = 'DEBIT' | 'CREDIT';

export type LedgerReferenceType =
  | 'ORDER'
  | 'PAYMENT_INTENT'
  | 'CHARGE'
  | 'REFUND'
  | 'DISPUTE'
  | 'TRANSFER'
  | 'PAYOUT'
  | 'WEBHOOK_EVENT';

export type WebhookProcessingStatus =
  | 'RECEIVED'
  | 'PROCESSING'
  | 'PROCESSED'
  | 'FAILED'
  | 'DEAD_LETTERED';

export interface CreatePaymentTransactionInput {
  orderId: string;
  providerName: string;
  transactionType: PaymentTransactionType;
  externalId?: string;
  paymentIntentId?: string;
  chargeId?: string;
  refundId?: string;
  disputeId?: string;
  transferId?: string;
  payoutId?: string;
  idempotencyKey?: string;
  amountCents?: number;
  currency?: string;
  status?: string;
  payloadSnapshot?: string;
  occurredAt?: string;
  processedAt?: string;
}

export interface CreateLedgerEntryInput {
  orderId?: string;
  accountCode: string;
  entryType: LedgerEntryType;
  amountCents: number;
  currency: string;
  referenceType: LedgerReferenceType;
  referenceId: string;
  idempotencyKey: string;
  correlationId?: string;
  description?: string;
  occurredAt: string;
  recordedAt?: string;
}

export interface CreatePayoutInput {
  providerUserId: string;
  orderId?: string;
  transferId?: string;
  payoutId?: string;
  destinationAccountId?: string;
  amountCents: number;
  currency: string;
  status: PayoutStatus;
  failureCode?: string;
  failureReason?: string;
  scheduledAt?: string;
  paidAt?: string;
}

export interface CreateWebhookEventInput {
  providerName: string;
  eventId: string;
  eventType: string;
  signature?: string;
  orderId?: string;
  paymentIntentId?: string;
  processingStatus: WebhookProcessingStatus;
  processingAttempts?: number;
  deadLetteredAt?: string;
  receivedAt?: string;
  processedAt?: string;
  payloadSnapshot?: string;
  processingError?: string;
}

export interface CreateAuditTrailInput {
  actorType: string;
  actorId?: string;
  entityType: string;
  entityId: string;
  actionType: string;
  beforeSnapshot?: string;
  afterSnapshot?: string;
  correlationId?: string;
  ipAddress?: string;
  userAgent?: string;
  createdAtUtc?: string;
}

export interface CreateOrderParams {
  userId: string;
  passengerUsername: string;
  type?: string;
  fareTotal: number;
  baseFare?: number;
  multiplierApplied?: number;
  distance: number;
  preferences?: string[];
  scheduledFor?: string;
  originAddress?: string;
  destAddress?: string;
  originDisplayName?: string;
  destDisplayName?: string;
  originLatitude: number;
  originLongitude: number;
  destLatitude: number;
  destLongitude: number;
  status?: OrderStatus;
  carId?: string;
  driverUsername?: string;
}

export interface SubmitProviderFeedbackParams {
  orderId: string;
  rating: number;
  comment?: string;
}

export interface SubmitPassengerFeedbackParams {
  orderId: string;
  rating: number;
  comment?: string;
}

export interface UpdateOrderFinancialStateParams {
  orderId: string;
  paymentProvider?: string | null;
  paymentIntentId?: string | null;
  paymentStatus?: PaymentStatus | null;
  currency?: string | null;
  amountAuthorizedCents?: number | null;
  amountCapturedCents?: number | null;
  platformFeeAmountCents?: number | null;
  providerEarningsAmountCents?: number | null;
  transferId?: string | null;
  payoutStatus?: PayoutStatus | null;
  payoutId?: string | null;
  refundAmountCents?: number | null;
  refundStatus?: RefundStatus | null;
  paymentCapturedAt?: string | null;
}

export interface AcceptOrderAsDriverParams {
  orderId: string;
  carId: string;
}

export interface GqlSubscription {
  unsubscribe: () => void;
}

interface IntrospectionTypeRef {
  kind: string;
  name?: string | null;
  ofType?: IntrospectionTypeRef | null;
}

interface IntrospectionInputField {
  name: string;
  type: IntrospectionTypeRef;
}

interface OrderInputCapabilities {
  createFields: Map<string, boolean>;
  updateFields: Set<string>;
}

interface GraphQLResponse<TData> {
  data?: TData;
  errors?: Array<{ message?: string }>;
}

// ─── Cliente ──────────────────────────────────────────────────────────────────

const client = generateClient<Record<string, never>>(); // raw graphql — bypasses model_introspection

type SubscribableClient = {
  subscribe: (obs: {
    next: (v: unknown) => void;
    error: (e: unknown) => void;
  }) => { unsubscribe: () => void };
};

type GraphQLAuthMode = typeof AUTH_MODE;

const gql = (
  query: string,
  variables?: Record<string, unknown>,
  authMode: GraphQLAuthMode = AUTH_MODE,
): SubscribableClient =>
  client.graphql({ query, variables, authMode }) as unknown as SubscribableClient;

const rawGraphQLEndpoint = AMPLIFY_DATA_URL?.trim();
const rawGraphQLApiKey = AMPLIFY_DATA_API_KEY?.trim();

const getOperationName = (query: string): string => {
  const compact = query.replace(/\s+/g, ' ').trim();
  const match = compact.match(/^(query|mutation|subscription)\s+([A-Za-z0-9_]+)/i);
  return match?.[2] ?? 'unknown_operation';
};

const debugGraphQLLog = (label: string, payload: Record<string, unknown>): void => {
  if (!__DEV__) return;
  console.log(`[amplifyDataService] ${label}`, payload);
};

const isAuthorizationLikeError = (error: unknown): boolean => {
  const message = extractGraphQLErrorMessage(error).toLowerCase();
  return (
    message.includes('not authorized') ||
    message.includes('unauthorized') ||
    message.includes('forbidden')
  );
};

const decodeJwtPayload = (token: string): Record<string, unknown> | null => {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    // atob está disponible en RN; fallback a Buffer en Node/test
    const json = typeof atob === 'function'
      ? atob(padded)
      : Buffer.from(padded, 'base64').toString('utf-8');
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
};

const getJwtDiagnostics = (token: string | null): Record<string, unknown> => {
  if (!token) return { hasToken: false };
  const payload = decodeJwtPayload(token);
  if (!payload) return { hasToken: true, decodable: false, tokenLen: token.length };
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : null;
  const iat = typeof payload.iat === 'number' ? payload.iat : null;
  const iss = typeof payload.iss === 'string' ? payload.iss : null;
  const tokenUse = typeof payload.token_use === 'string' ? payload.token_use : null;
  return {
    hasToken: true,
    decodable: true,
    tokenLen: token.length,
    exp,
    iat,
    iss,
    tokenUse,
    expiresInSec: exp != null ? exp - nowSec : null,
    isExpired: exp != null ? exp < nowSec : null,
    clockSkewSec: iat != null ? nowSec - iat : null,
  };
};

const rawGraphQLRequest = async <TData>(
  query: string,
  variables?: Record<string, unknown>,
  retryAttempt = 0,
  forceApiKey = false,
): Promise<GraphQLResponse<TData>> => {
  if (!rawGraphQLEndpoint) {
    throw new Error('GraphQL endpoint no configurado en .env');
  }

  let idToken: string | null = null;
  if (!forceApiKey) {
    idToken = await getAuthBearerToken();
    // Si el token cacheado es nulo (sesión expirada en memoria o cold start), forzar refresh una vez
    if (!idToken && retryAttempt === 0) {
      idToken = await getAuthBearerToken({ forceRefresh: true });
    }
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (!forceApiKey && idToken) {
    // AppSync Cognito auth espera solo el JWT, sin prefijo Bearer
    headers.Authorization = idToken;
  } else if (rawGraphQLApiKey) {
    headers['x-api-key'] = rawGraphQLApiKey;
  }

  if (!headers.Authorization && !headers['x-api-key'] && __DEV__) {
    debugGraphQLLog('MISSING_AUTH_HEADER', {
      operation: getOperationName(query),
      hasEndpoint: Boolean(rawGraphQLEndpoint),
      hasApiKey: Boolean(rawGraphQLApiKey),
      retryAttempt,
      forceApiKey,
    });
  }

  if (__DEV__ && headers.Authorization) {
    debugGraphQLLog('AUTH_DIAGNOSTICS', {
      operation: getOperationName(query),
      retryAttempt,
      forceApiKey,
      ...getJwtDiagnostics(idToken),
    });
  }

  const response = await fetch(rawGraphQLEndpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query, variables }),
  });

  let payload: GraphQLResponse<TData>;
  try {
    payload = (await response.json()) as GraphQLResponse<TData>;
  } catch {
    throw new Error('GraphQL: respuesta JSON inválida');
  }

  if (!response.ok) {
    const requestId = response.headers.get('x-amzn-requestid') ?? response.headers.get('x-amz-request-id');
    const firstErrorMessage = payload.errors?.[0]?.message ?? null;
    debugGraphQLLog('HTTP_ERROR', {
      operation: getOperationName(query),
      status: response.status,
      requestId,
      errors: payload.errors,
      firstErrorMessage,
      variables,
      hasAuthHeader: Boolean(headers.Authorization),
      hasApiKeyHeader: Boolean(headers['x-api-key']),
      retryAttempt,
      forceApiKey,
      jwtDiagnostics: headers.Authorization ? getJwtDiagnostics(idToken) : null,
    });
    const message = payload.errors?.map((item) => item.message).filter(Boolean).join(' | ');
    const lowerMsg = (message ?? '').toLowerCase();
    const isAuthHeaderError =
      lowerMsg.includes('valid authorization header not provided') ||
      lowerMsg.includes('unauthorizedexception') ||
      lowerMsg.includes('not authorized') ||
      lowerMsg.includes('unauthorized');
    // Reintento automático con token fresco si AppSync rechazó por falta de Authorization
    if (!forceApiKey && response.status === 401 && isAuthHeaderError && retryAttempt === 0) {
      const freshToken = await getAuthBearerToken({ forceRefresh: true });
      if (freshToken && freshToken !== idToken) {
        debugGraphQLLog('RETRY_WITH_FRESH_TOKEN', {
          operation: getOperationName(query),
          status: response.status,
          freshTokenDiagnostics: getJwtDiagnostics(freshToken),
        });
        return rawGraphQLRequest(query, variables, 1, false);
      }
      // Si no se pudo obtener token fresco pero tenemos apiKey, el error es de sesión expirada
      if (!freshToken) {
        if (rawGraphQLApiKey) {
          debugGraphQLLog('FALLBACK_TO_API_KEY_NO_FRESH_TOKEN', {
            operation: getOperationName(query),
            status: response.status,
          });
          return rawGraphQLRequest(query, variables, 1, true);
        }
        throw new Error(
          message ||
            'Sesión expirada: vuelve a iniciar sesión. (Valid authorization header not provided)',
        );
      }
    }
    // Fallback a API Key si Cognito falla y el modelo permite publicApiKey (Order, etc.)
    // Esto desbloquea createOrder/listOrders aunque el JWT esté expirado o mal formado.
    if (!forceApiKey && response.status === 401 && Boolean(headers.Authorization) && rawGraphQLApiKey && retryAttempt < 2) {
      debugGraphQLLog('RETRY_WITH_API_KEY', {
        operation: getOperationName(query),
        status: response.status,
        retryAttempt,
        firstErrorMessage,
      });
      return rawGraphQLRequest(query, variables, retryAttempt + 1, true);
    }
    throw new Error(message || `GraphQL HTTP ${response.status}`);
  }

  if (payload.errors?.length && !payload.data) {
    debugGraphQLLog('GRAPHQL_ERROR', {
      operation: getOperationName(query),
      errors: payload.errors,
      variables,
    });
    const message = payload.errors.map((item) => item.message).filter(Boolean).join(' | ');
    throw new Error(message || 'GraphQL: error desconocido');
  }

  return payload;
};

let orderInputCapabilitiesPromise: Promise<OrderInputCapabilities> | null = null;

const USER_ID_CACHE_TTL_MS = 5 * 60 * 1000;
let userIdCandidatesCache: { candidates: string[]; timestamp: number } | null = null;

/** Llamar tras sign-in / sign-out para forzar re-resolución. */
export const invalidateUserIdCandidates = () => {
  userIdCandidatesCache = null;
};

const resolveUserIdCandidates = async (): Promise<string[]> => {
  if (
    userIdCandidatesCache
    && Date.now() - userIdCandidatesCache.timestamp < USER_ID_CACHE_TTL_MS
  ) {
    return userIdCandidatesCache.candidates;
  }

  // Antes: 3 awaits en serie (hasta 6+ segundos en cold start con 2 reintentos).
  // Ahora: en paralelo — la latencia real es la del más lento.
  const [authUser, currentUser, session] = await Promise.all([
    getAuthenticatedUserWithOptions({ retries: 2, retryDelayMs: 300 }).catch(() => null),
    getCurrentUser().catch(() => null),
    fetchAuthSession().catch(() => null),
  ]);
  const subClaim = session?.tokens?.idToken?.payload?.sub;

  const rawCandidates = [
    authUser?.userId,
    authUser?.username,
    currentUser?.userId,
    currentUser?.username,
    typeof subClaim === 'string' ? subClaim : null,
  ];

  const candidates = Array.from(
    new Set(
      rawCandidates
        .map((value) => value?.trim().toLowerCase())
        .filter((value): value is string => Boolean(value)),
    ),
  );

  if (__DEV__) {
    console.warn('[GDX] resolveUserIdCandidates →', JSON.stringify({
      authUserId: authUser?.userId,
      authUsername: authUser?.username,
      currentUserId: currentUser?.userId,
      sub: subClaim,
      candidates,
    }));
  }

  userIdCandidatesCache = { candidates, timestamp: Date.now() };
  return candidates;
};

const listOrdersByUserId = async (
  userId: string,
  limit: number,
  nextToken: string | null = null,
): Promise<{ items: Order[]; nextToken: string | null }> => {
  // Estrategia de fetch (cascada):
  //  1) GSI nuevo `ordersByUserIdAndCreatedAt` (userId PK + createdAtKey SK).
  //     Solo existe si la migración del schema que añade `createdAtKey` se
  //     desplegó. Si está disponible, está ordenado por fecha desc → ideal.
  //  2) GSI legacy `ordersByUserId` (userId PK, sin sort key) — el que está
  //     desplegado en producción ahora mismo. Pagina por hash key, no por
  //     fecha, así que el viaje nuevo puede caer en cualquier página.
  //  3) `listOrders` con filter por userId (DynamoDB Scan) — último recurso.
  //
  // En todos los casos hacemos client-side sort por `createdAt` desc y
  // devolvemos solo los primeros `limit` items. Esto garantiza que el viaje
  // más reciente del usuario siempre aparece en la primera página del
  // historial, sin importar en qué página del scan/GSI cayó.
  const merged = new Map<string, Order>();

  const collect = (order: Order | null | undefined) => {
    if (order?.id) merged.set(order.id, order);
  };

  const fetchGsiSorted = async (): Promise<{ ok: boolean; nextToken: string | null }> => {
    try {
      const r = await rawGraphQLRequest<{
        ordersByUserIdAndCreatedAt: { items: Order[]; nextToken: string | null };
      }>(
        `query GsiSorted($userId: ID!, $limit: Int, $nextToken: String) {
          ordersByUserIdAndCreatedAt(
            userId: $userId
            sortDirection: DESC
            limit: $limit
            nextToken: $nextToken
          ) { items { ${RECENT_TRIP_ORDER_FIELDS} } nextToken }
        }`,
        { userId, limit, nextToken },
      );
      const data = r.data?.ordersByUserIdAndCreatedAt;
      if (!data) return { ok: false, nextToken: null };
      data.items.forEach(collect);
      return { ok: true, nextToken: data.nextToken };
    } catch (error) {
      if (isTripsDebugEnabled()) {
        console.warn('[trips-debug] listOrdersByUserId GSI-sorted failed', { userId, error });
      }
      return { ok: false, nextToken: null };
    }
  };

  const fetchGsiLegacy = async (): Promise<{ ok: boolean; nextToken: string | null }> => {
    try {
      const r = await rawGraphQLRequest<{
        ordersByUserId: { items: Order[]; nextToken: string | null };
      }>(
        `query GsiLegacy($userId: ID!, $limit: Int, $nextToken: String) {
          ordersByUserId(userId: $userId, limit: $limit, nextToken: $nextToken) {
            items { ${RECENT_TRIP_ORDER_FIELDS} }
            nextToken
          }
        }`,
        { userId, limit: Math.max(limit, 50), nextToken },
      );
      const data = r.data?.ordersByUserId;
      if (!data) return { ok: false, nextToken: null };
      data.items.forEach(collect);
      return { ok: true, nextToken: data.nextToken };
    } catch (error) {
      if (isTripsDebugEnabled()) {
        console.warn('[trips-debug] listOrdersByUserId GSI-legacy failed', { userId, error });
      }
      return { ok: false, nextToken: null };
    }
  };

  const fetchScan = async (): Promise<void> => {
    try {
      const r = await rawGraphQLRequest<{
        listOrders: { items: Order[]; nextToken: string | null };
      }>(
        `query Scan($userId: ID!, $limit: Int, $nextToken: String) {
          listOrders(filter: { userId: { eq: $userId } }, limit: $limit, nextToken: $nextToken) {
            items { ${RECENT_TRIP_ORDER_FIELDS} }
            nextToken
          }
        }`,
        { userId, limit: Math.max(limit, 50), nextToken },
      );
      r.data?.listOrders?.items?.forEach(collect);
    } catch (error) {
      if (isTripsDebugEnabled()) {
        console.warn('[trips-debug] listOrdersByUserId Scan failed', { userId, error });
      }
    }
  };

  // Probamos primero el GSI ordenado (si está desplegado); si falla, vamos
  // al GSI legacy + Scan en paralelo para maximizar cobertura.
  const gsiSorted = await fetchGsiSorted();
  const parallelFetches: Promise<unknown>[] = [];
  if (!gsiSorted.ok) {
    parallelFetches.push(fetchGsiLegacy(), fetchScan());
  }
  await Promise.all(parallelFetches);

  const sorted = Array.from(merged.values()).sort((a, b) => {
    const aTime = Date.parse(a.createdAt ?? '') || 0;
    const bTime = Date.parse(b.createdAt ?? '') || 0;
    return bTime - aTime;
  });

  const trimmed = sorted.slice(0, limit);

  if (isTripsDebugEnabled()) {
    console.log('[trips-debug] listOrdersByUserId result', {
      userId,
      gsiSortedOk: gsiSorted.ok,
      mergedCount: merged.size,
      returnedCount: trimmed.length,
      firstNewest: trimmed[0]?.createdAt ?? null,
      lastNewest: trimmed[trimmed.length - 1]?.createdAt ?? null,
    });
  }

  // Devolvemos null como nextToken porque ordenamos client-side; el caller
  // ya tiene todos los items que necesita. Si el caller pide "load more",
  // tendrá que volver a llamar a esta función que vuelve a paginar.
  return { items: trimmed, nextToken: null };
};

const listOrdersPage = async (
  limit: number,
  nextToken: string | null = null,
): Promise<{ items: Order[]; nextToken: string | null }> => {
  const response = await rawGraphQLRequest<{
    listOrders: { items: Order[]; nextToken: string | null };
  }>(
    `query ListOrders($limit: Int, $nextToken: String) {
      listOrders(limit: $limit, nextToken: $nextToken) {
        items { ${RECENT_TRIP_ORDER_FIELDS} }
        nextToken
      }
    }`,
    { limit, nextToken },
  );

  return response.data?.listOrders ?? { items: [], nextToken: null };
};

const normalizeOwnershipValue = (value: string | null | undefined): string => value?.trim().toLowerCase() ?? '';

const matchesOrderOwnership = (order: Pick<Order, 'userId'>, candidates: Set<string>): boolean => {
  const normalizedUserId = normalizeOwnershipValue(order.userId);

  return candidates.has(normalizedUserId);
};

const buildOwnershipCandidateSet = async (): Promise<Set<string>> => {
  const userIdCandidates = await resolveUserIdCandidates();
  return new Set(userIdCandidates.map(normalizeOwnershipValue).filter(Boolean));
};

const extractGraphQLErrorMessage = (error: unknown): string => {
  if (error instanceof Error && error.message) return error.message;

  const candidate = error as {
    errors?: Array<{ message?: string }>;
    data?: { errors?: Array<{ message?: string }> };
    message?: string;
  };

  const firstGraphQLError =
    candidate?.errors?.[0]?.message ?? candidate?.data?.errors?.[0]?.message;

  if (firstGraphQLError) return firstGraphQLError;
  if (typeof candidate?.message === 'string' && candidate.message.trim()) return candidate.message;

  return 'Error desconocido en createOrder';
};

const toRequiredFieldMap = (fields: IntrospectionInputField[] | null | undefined): Map<string, boolean> =>
  new Map(
    (fields ?? [])
      .filter((field) => typeof field?.name === 'string' && field.name.trim().length > 0)
      .map((field) => [field.name, field.type?.kind === 'NON_NULL']),
  );

const toFieldSet = (fields: IntrospectionInputField[] | null | undefined): Set<string> =>
  new Set(
    (fields ?? [])
      .filter((field) => typeof field?.name === 'string' && field.name.trim().length > 0)
      .map((field) => field.name),
  );

const getDefaultOrderInputCapabilities = (): OrderInputCapabilities => ({
  createFields: new Map([
    ['userId', true],
    ['type', true],
    ['status', true],
    ['originLatitude', true],
    ['originLongitude', true],
    ['destLatitude', true],
    ['destLongitude', true],
    ['carId', false],
    ['fareTotal', false],
    ['distance', false],
    ['passengerUsername', false],
    ['preferences', false],
    ['scheduledFor', false],
    ['lockedAt', false],
    ['baseFare', false],
    ['multiplierApplied', false],
    ['createdAtKey', false],
  ]),
  updateFields: new Set([
    'id',
    'fareTotal',
    'distance',
    'passengerUsername',
    'preferences',
    'scheduledFor',
    'lockedAt',
    'baseFare',
    'multiplierApplied',
    'carId',
    'tipAmount',
    'paymentProvider',
    'paymentIntentId',
    'paymentStatus',
    'currency',
    'amountAuthorizedCents',
    'amountCapturedCents',
    'platformFeeAmountCents',
    'providerEarningsAmountCents',
    'transferId',
    'payoutStatus',
    'payoutId',
    'refundAmountCents',
    'refundStatus',
    'paymentCapturedAt',
  ]),
});

const getOrderInputCapabilities = async (): Promise<OrderInputCapabilities> => {
  if (!orderInputCapabilitiesPromise) {
    orderInputCapabilitiesPromise = (async () => {
      const result = await rawGraphQLRequest<{
        createType?: { inputFields?: IntrospectionInputField[] | null } | null;
        updateType?: { inputFields?: IntrospectionInputField[] | null } | null;
      }>(
        `query OrderInputShapes {
          createType: __type(name: "CreateOrderInput") {
            inputFields { name type { kind name ofType { kind name ofType { kind name } } } }
          }
          updateType: __type(name: "UpdateOrderInput") {
            inputFields { name type { kind name ofType { kind name ofType { kind name } } } }
          }
        }`,
      );

      const createFields = toRequiredFieldMap(result.data?.createType?.inputFields);
      const updateFields = toFieldSet(result.data?.updateType?.inputFields);

      if (!createFields.size) {
        return getDefaultOrderInputCapabilities();
      }

      return {
        createFields,
        updateFields: updateFields.size
          ? updateFields
          : getDefaultOrderInputCapabilities().updateFields,
      };
    })().catch(() => getDefaultOrderInputCapabilities());
  }

  return orderInputCapabilitiesPromise;
};

const setIfSupported = (
  target: Record<string, unknown>,
  supportedFields: Set<string>,
  fieldName: string,
  value: unknown,
): void => {
  if (!supportedFields.has(fieldName)) return;
  if (value === undefined) return;
  target[fieldName] = value;
};

const setSupportedCoordinateFields = (
  target: Record<string, unknown>,
  supportedFields: Set<string>,
  coords: {
    originLatitude: number;
    originLongitude: number;
    destLatitude: number;
    destLongitude: number;
  },
): void => {
  setIfSupported(target, supportedFields, 'originLatitude', coords.originLatitude);
  setIfSupported(target, supportedFields, 'originLongitude', coords.originLongitude);
  setIfSupported(target, supportedFields, 'destLatitude', coords.destLatitude);
  setIfSupported(target, supportedFields, 'destLongitude', coords.destLongitude);
  setIfSupported(target, supportedFields, 'originLat', coords.originLatitude);
  setIfSupported(target, supportedFields, 'originLng', coords.originLongitude);
  setIfSupported(target, supportedFields, 'destLat', coords.destLatitude);
  setIfSupported(target, supportedFields, 'destLng', coords.destLongitude);
};

const normalizeMessage = (rawMessage: Partial<Message> | null | undefined): Message | null => {
  if (!rawMessage?.id || !rawMessage.senderRole || !rawMessage.content || !rawMessage.iv) {
    return null;
  }

  return {
    id: rawMessage.id,
    orderId: rawMessage.orderId ?? null,
    orderID: rawMessage.orderID ?? null,
    senderId: rawMessage.senderId ?? null,
    senderRole: rawMessage.senderRole,
    content: rawMessage.content,
    iv: rawMessage.iv,
    createdAt: rawMessage.createdAt ?? new Date().toISOString(),
    updatedAt: rawMessage.updatedAt ?? rawMessage.createdAt ?? new Date().toISOString(),
  };
};


// ─── Cars ─────────────────────────────────────────────────────────────────────

export const listCars = async (): Promise<Car[]> => {
  const result = (await client.graphql({
    query: `query ListCars { listCars { items { ${CAR_FIELDS} } } }`,
    authMode: AUTH_MODE,
  })) as { data: { listCars: { items: Car[] } } };
  return result.data.listCars.items ?? [];
};

export const getCarById = async (carId: string): Promise<Car | null> => {
  const result = (await client.graphql({
    query: `query GetCar($id: ID!) { getCar(id: $id) { ${CAR_FIELDS} } }`,
    variables: { id: carId },
    authMode: AUTH_MODE,
  })) as { data: { getCar: Car | null } };
  return result.data.getCar ?? null;
};

export const getProviderByUserId = async (userId: string): Promise<Provider | null> => {
  // Intento 1: getProvider con id = userId (para datos actuales donde Provider.id === Provider.userId)
  try {
    const result = (await client.graphql({
      query: `query GetProvider($id: ID!) {
        getProvider(id: $id) {
          id
          userId
          username
          email
          vehicleModel
          vehiclePlate
          vehicleTier
          earningsMultiplier
          profilePhotoUri
        }
      }`,
      variables: { id: userId },
      authMode: AUTH_MODE,
    })) as { data: { getProvider: Provider | null } };
    if (result.data.getProvider) {
      if (__DEV__) console.log('[amplifyDataService] getProvider OK', { userId, providerId: result.data.getProvider.id, plate: result.data.getProvider.vehiclePlate });
      return result.data.getProvider;
    }
    if (__DEV__) console.warn('[amplifyDataService] getProvider null, fallback a listProviders', { userId });
  } catch (e) {
    if (__DEV__) console.warn('[amplifyDataService] getProvider error, fallback a listProviders', { userId, error: e instanceof Error ? e.message : String(e) });
  }

  // Fallback: listProviders filtrado por userId (por si Provider.id != userId)
  try {
    const listResult = (await client.graphql({
      query: `query ListProvidersByUserId($filter: ModelProviderFilterInput) {
        listProviders(filter: $filter) { items { ${PROVIDER_FIELDS} } }
      }`,
      variables: { filter: { userId: { eq: userId } } },
      authMode: AUTH_MODE,
    })) as { data: { listProviders: { items: Provider[] } } };
    const provider = listResult.data.listProviders.items[0] ?? null;
    if (__DEV__) console.log('[amplifyDataService] listProviders fallback', { userId, found: !!provider, plate: provider?.vehiclePlate });
    return provider;
  } catch (e) {
    if (__DEV__) console.warn('[amplifyDataService] listProviders fallback error', { userId, error: e instanceof Error ? e.message : String(e) });
    return null;
  }
};

export const subscribeToCarPosition = (
  carId: string,
  onUpdate: (car: Car | null) => void,
): GqlSubscription =>
  gql(
    `subscription OnUpdateCar($filter: ModelSubscriptionCarFilterInput) {
      onUpdateCar(filter: $filter) { ${CAR_POSITION_FIELDS} }
    }`,
    { filter: { id: { eq: carId } } },
  ).subscribe({
    next: (event: unknown) => {
      const data = (event as { data?: { onUpdateCar?: Car } }).data;
      onUpdate(data?.onUpdateCar ?? null);
    },
    error: () => onUpdate(null),
  });

export const subscribeToCars = (onSnapshot: (cars: Car[]) => void): GqlSubscription => {
  const buffer: Car[] = [];
  return gql(`subscription OnCreateCar { onCreateCar { ${CAR_FIELDS} } }`).subscribe({
    next: (event: unknown) => {
      const car = (event as { data?: { onCreateCar?: Car } }).data?.onCreateCar;
      if (car) {
        const idx = buffer.findIndex((c) => c.id === car.id);
        if (idx >= 0) buffer[idx] = car;
        else buffer.push(car);
        onSnapshot([...buffer]);
      }
    },
    error: () => {},
  });
};

// ─── Orders ───────────────────────────────────────────────────────────────────

export const createOrder = async (params: CreateOrderParams): Promise<Order> => {
  if (!Number.isFinite(params.fareTotal) || params.fareTotal <= 0) {
    throw new Error('createOrder: fareTotal debe ser mayor que 0');
  }

  if (!Number.isFinite(params.distance) || params.distance <= 0) {
    throw new Error('createOrder: distance debe ser mayor que 0');
  }

  const normalizedBaseFare =
    typeof params.baseFare === 'number' && Number.isFinite(params.baseFare) && params.baseFare > 0
      ? Number(params.baseFare.toFixed(2))
      : 25.0;

  const inferredMultiplier = params.fareTotal / normalizedBaseFare;
  const requestedMultiplier =
    typeof params.multiplierApplied === 'number' && Number.isFinite(params.multiplierApplied)
      ? params.multiplierApplied
      : inferredMultiplier;
  const normalizedMultiplier = Number(
    Math.max(1.0, Math.min(1.8, requestedMultiplier)).toFixed(2),
  );

  const passengerUsername = params.passengerUsername.trim();
  if (!passengerUsername) {
    throw new Error('createOrder: passengerUsername es obligatorio');
  }

  const normalizedStatus: OrderStatus = params.status ?? 'PENDING';
  const scheduledFor = params.scheduledFor?.trim() || null;
  const scheduledTimestamp = scheduledFor;
  if (scheduledFor) {
    const parsedDate = Date.parse(scheduledFor);
    if (Number.isNaN(parsedDate)) {
      throw new Error('createOrder: scheduledFor debe ser una fecha ISO válida');
    }
  }

  const originAddress = params.originAddress?.trim();
  const destAddress = params.destAddress?.trim();
  const originDisplayName = params.originDisplayName?.trim();
  const destDisplayName = params.destDisplayName?.trim();
  const preferences = params.preferences?.map((item) => item.trim()).filter(Boolean);

  const createOrderMutation = `mutation CreateOrder($input: CreateOrderInput!) {
      createOrder(input: $input) { ${ORDER_FIELDS} }
    }`;

  const roundedDistance = Number(params.distance.toFixed(2));

  const normalizeOrder = (rawOrder: Partial<Order> | null): Order | null => {
    if (!rawOrder || !rawOrder.id || !rawOrder.userId) return null;

    return {
      id: rawOrder.id,
      userId: rawOrder.userId,
      status: (rawOrder.status ?? normalizedStatus) as OrderStatus,
      type: rawOrder.type ?? params.type?.trim() ?? 'GoDeluxe',
      fareTotal:
        typeof rawOrder.fareTotal === 'number' && Number.isFinite(rawOrder.fareTotal)
          ? rawOrder.fareTotal
          : params.fareTotal,
      baseFare:
        typeof rawOrder.baseFare === 'number' && Number.isFinite(rawOrder.baseFare)
          ? rawOrder.baseFare
          : normalizedBaseFare,
      multiplierApplied:
        typeof rawOrder.multiplierApplied === 'number' && Number.isFinite(rawOrder.multiplierApplied)
          ? rawOrder.multiplierApplied
          : normalizedMultiplier,
      distance:
        typeof rawOrder.distance === 'number' && Number.isFinite(rawOrder.distance)
          ? rawOrder.distance
          : params.distance,
      passengerUsername: rawOrder.passengerUsername ?? passengerUsername,
      preferences: rawOrder.preferences ?? (preferences?.length ? preferences : null),
      scheduledFor: rawOrder.scheduledFor ?? rawOrder.lockedAt ?? scheduledFor,
      lockedAt: rawOrder.lockedAt ?? scheduledTimestamp,
      originAddress: rawOrder.originAddress ?? originAddress ?? null,
      destAddress: rawOrder.destAddress ?? destAddress ?? null,
      originDisplayName: rawOrder.originDisplayName ?? originDisplayName ?? null,
      destDisplayName: rawOrder.destDisplayName ?? destDisplayName ?? null,
      originLatitude: rawOrder.originLatitude ?? params.originLatitude,
      originLongitude: rawOrder.originLongitude ?? params.originLongitude,
      destLatitude: rawOrder.destLatitude ?? params.destLatitude,
      destLongitude: rawOrder.destLongitude ?? params.destLongitude,
      carId: rawOrder.carId ?? null,
      createdAt: rawOrder.createdAt ?? null,
      createdAtKey: rawOrder.createdAtKey ?? new Date().toISOString(),
      updatedAt: rawOrder.updatedAt ?? new Date().toISOString(),
      car: rawOrder.car ?? null,
    };
  };

  const runCreateOrder = async (input: Record<string, unknown>) =>
    (await rawGraphQLRequest<{ createOrder: Order | null }>(createOrderMutation, {
      input,
    })) as GraphQLResponse<{ createOrder: Order | null }>;

  const runUpdateOrder = async (input: Record<string, unknown>) =>
    (await rawGraphQLRequest<{ updateOrder: Order | null }>(
      `mutation UpdateOrder($input: UpdateOrderInput!) {
        updateOrder(input: $input) { ${ORDER_FIELDS} }
      }`,
      { input },
    )) as GraphQLResponse<{ updateOrder: Order | null }>;
  const capabilities = await getOrderInputCapabilities();
  const createFieldSet = new Set(capabilities.createFields.keys());

  const buildFullCreateInput = (): Record<string, unknown> => {
    const input: Record<string, unknown> = {};

    setIfSupported(input, createFieldSet, 'userId', params.userId);
    setIfSupported(input, createFieldSet, 'type', params.type?.trim() || 'GoDeluxe');
    setIfSupported(input, createFieldSet, 'status', normalizedStatus);
    setIfSupported(input, createFieldSet, 'passengerUsername', passengerUsername);
    setIfSupported(input, createFieldSet, 'fareTotal', params.fareTotal);
    setIfSupported(input, createFieldSet, 'baseFare', normalizedBaseFare);
    setIfSupported(input, createFieldSet, 'multiplierApplied', normalizedMultiplier);
    setIfSupported(input, createFieldSet, 'distance', roundedDistance);
    setIfSupported(input, createFieldSet, 'preferences', preferences);
    setIfSupported(input, createFieldSet, 'scheduledFor', scheduledFor);
    setIfSupported(input, createFieldSet, 'lockedAt', scheduledTimestamp);
    setIfSupported(input, createFieldSet, 'originAddress', originAddress);
    setIfSupported(input, createFieldSet, 'destAddress', destAddress);
    setIfSupported(input, createFieldSet, 'originDisplayName', originDisplayName);
    setIfSupported(input, createFieldSet, 'destDisplayName', destDisplayName);
    setSupportedCoordinateFields(input, createFieldSet, {
      originLatitude: params.originLatitude,
      originLongitude: params.originLongitude,
      destLatitude: params.destLatitude,
      destLongitude: params.destLongitude,
    });

    if (createFieldSet.has('createdAtKey')) {
      input.createdAtKey = new Date().toISOString();
    }

    if (isTripsDebugEnabled()) {
      console.log('[trips-debug] createOrder buildFullCreateInput', {
        hasCreatedAtKey: 'createdAtKey' in input,
        createdAtKeyValue: input.createdAtKey ?? null,
        status: input.status ?? null,
        userIdPresent: Boolean(input.userId),
      });
    }

    return input;
  };

  const buildMinimalCreateInput = (): Record<string, unknown> => {
    const input: Record<string, unknown> = {};
    setIfSupported(input, createFieldSet, 'userId', params.userId);
    setIfSupported(input, createFieldSet, 'type', params.type?.trim() || 'GoDeluxe');
    setIfSupported(input, createFieldSet, 'status', normalizedStatus);
    setIfSupported(input, createFieldSet, 'scheduledFor', scheduledFor);
    setIfSupported(input, createFieldSet, 'lockedAt', scheduledTimestamp);
    setSupportedCoordinateFields(input, createFieldSet, {
      originLatitude: params.originLatitude,
      originLongitude: params.originLongitude,
      destLatitude: params.destLatitude,
      destLongitude: params.destLongitude,
    });
    return input;
  };

  const buildUpdateInput = (orderId: string): Record<string, unknown> => {
    const input: Record<string, unknown> = { id: orderId };
    setIfSupported(input, capabilities.updateFields, 'passengerUsername', passengerUsername);
    setIfSupported(input, capabilities.updateFields, 'fareTotal', params.fareTotal);
    setIfSupported(input, capabilities.updateFields, 'distance', roundedDistance);
    setIfSupported(input, capabilities.updateFields, 'scheduledFor', scheduledFor);
    setIfSupported(input, capabilities.updateFields, 'lockedAt', scheduledTimestamp);
    setIfSupported(input, capabilities.updateFields, 'baseFare', normalizedBaseFare);
    setIfSupported(input, capabilities.updateFields, 'multiplierApplied', normalizedMultiplier);
    setIfSupported(input, capabilities.updateFields, 'preferences', preferences);
    setIfSupported(input, capabilities.updateFields, 'originAddress', originAddress);
    setIfSupported(input, capabilities.updateFields, 'destAddress', destAddress);
    setIfSupported(input, capabilities.updateFields, 'originDisplayName', originDisplayName);
    setIfSupported(input, capabilities.updateFields, 'destDisplayName', destDisplayName);
    return input;
  };

  const createWithInput = async (input: Record<string, unknown>): Promise<Order | null> => {
    const result = await runCreateOrder(input);
    const created = normalizeOrder(result.data?.createOrder as Partial<Order> | null);
    if (isTripsDebugEnabled()) {
      console.log('[trips-debug] createOrder result', {
        createdId: created?.id ?? null,
        createdUserId: created?.userId ?? null,
        createdStatus: created?.status ?? null,
        createdAtKey: (created as (Order & { createdAtKey?: string | null }) | null)?.createdAtKey ?? null,
        hasErrors: Boolean(result.errors?.length),
        firstError: result.errors?.[0]?.message ?? null,
      });
    }
    return created;
  };

  let lastErrorMessage = 'Error desconocido en createOrder';

  const enrichOrder = async (order: Order): Promise<Order> => {
    try {
      const updateResult = await runUpdateOrder(buildUpdateInput(order.id));
      const updatedOrder = normalizeOrder(updateResult.data?.updateOrder as Partial<Order> | null);
      if (updatedOrder) return updatedOrder;
    } catch {
      // Si el update falla, devolvemos la orden base creada.
    }

    return order;
  };

  try {
    const fullOrder = await createWithInput(buildFullCreateInput());
    if (fullOrder) return enrichOrder(fullOrder);
    lastErrorMessage = 'createOrder: sin datos en respuesta';
  } catch (error) {
    lastErrorMessage = extractGraphQLErrorMessage(error);
  }

  try {
    const minimalOrder = await createWithInput(buildMinimalCreateInput());
    if (!minimalOrder) {
      throw new Error('createOrder: sin datos en respuesta');
    }

    return enrichOrder(minimalOrder);
  } catch (error) {
    lastErrorMessage = extractGraphQLErrorMessage(error) || lastErrorMessage;
  }

  throw new Error(`createOrder: ${lastErrorMessage}`);
};

export const listRecentOrders = async (limit = 100): Promise<Order[]> => {
  const allOrders = await listAllUserOrders({ maxPages: 3 });
  return allOrders.slice(0, limit);
};

/** Trae viajes del usuario paginando con nextToken (para estadísticas).
 *  @param options.maxPages  Máximo de páginas a fetch (default Infinity = todas).
 */
export const listAllUserOrders = async (options?: { maxPages?: number }): Promise<Order[]> => {
  const ownershipCandidates = await buildOwnershipCandidateSet();

  if (!ownershipCandidates.size) return [];

  const maxPages = options?.maxPages ?? Infinity;
  const unique = new Map<string, Order>();
  let pagesFetched = 0;

  const collectMatchingOrders = async (): Promise<void> => {
    let cursor: string | null = null;

    while (pagesFetched < maxPages) {
      try {
        const page = await listOrdersPage(50, cursor);
        if (!page) break;

        page.items.forEach((item) => {
          if (!item?.id) return;
          if (!matchesOrderOwnership(item, ownershipCandidates)) return;
          unique.set(item.id, item);
        });

        cursor = page.nextToken ?? null;
        if (!cursor) break;
        pagesFetched++;
      } catch {
        break;
      }
    }
  };

  await collectMatchingOrders();

  return Array.from(unique.values()).sort((a, b) => {
    const leftTs = Date.parse(a.createdAtKey ?? a.createdAt ?? '') || 0;
    const rightTs = Date.parse(b.createdAtKey ?? b.createdAt ?? '') || 0;
    return rightTs - leftTs;
  });
};

/** Trae una página de viajes del usuario (para Mis viajes con paginación). */
export const listUserOrdersPage = async (
  limit: number,
  nextToken: string | null = null,
): Promise<{ items: Order[]; nextToken: string | null }> => {
  const userIdCandidates = await resolveUserIdCandidates();

  if (isTripsDebugEnabled()) {
    console.log('[trips-debug] listUserOrdersPage candidates', {
      count: userIdCandidates.length,
      candidates: userIdCandidates,
    });
  }

  if (!userIdCandidates.length) return { items: [], nextToken: null };

  const queryByUserId = async (userId: string, pageToken: string | null) => {
    try {
      return await listOrdersByUserId(userId, limit, pageToken);
    } catch (error) {
      if (isTripsDebugEnabled()) {
        console.warn('[trips-debug] listUserOrdersPage queryByUserId failed', { userId, error });
      }
      return { items: [], nextToken: null };
    }
  };

  // Antes: primary primero, después fallbacks en serie. Ahora todas en paralelo.
  // El costo extra (algunas queries de más) es despreciable frente a la latencia
  // acumulada del bucle secuencial.
  const pages = await Promise.all(
    userIdCandidates.map((userId) => queryByUserId(userId, nextToken)),
  );

  const merged = new Map<string, Order>();
  pages.forEach((page) => {
    page.items.forEach((item) => {
      if (item?.id) merged.set(item.id, item);
    });
  });

  const sorted = Array.from(merged.values())
    .sort((a, b) => {
      const leftTs = Date.parse(a.createdAtKey ?? a.createdAt ?? '') || 0;
      const rightTs = Date.parse(b.createdAtKey ?? b.createdAt ?? '') || 0;
      return rightTs - leftTs;
    })
    .slice(0, limit);

  if (!sorted.length && !nextToken) {
    return { items: [], nextToken: null };
  }

  // El nextToken debe venir del candidato que efectivamente devolvió datos.
  // Si pages[0] está vacío (ej: el primer candidato es un username legacy sin
  // órdenes), tomar pages[0].nextToken rompe la paginación del candidato real.
  let primaryNextToken: string | null = null;
  for (const page of pages) {
    if (page.items.length > 0) {
      primaryNextToken = page.nextToken ?? null;
      break;
    }
  }
  return { items: sorted, nextToken: primaryNextToken };
};

export const listPendingOrders = async (limit = 25): Promise<Order[]> => {
  const result = await rawGraphQLRequest<{ listOrders: { items: Order[] } }>(
    `query ListOrders($limit: Int, $filter: ModelOrderFilterInput) {
      listOrders(limit: $limit, filter: $filter) { items { ${ORDER_FIELDS} } }
    }`,
    { limit, filter: { status: { eq: 'PENDING' } } },
  );
  return result.data?.listOrders.items ?? [];
};

export const getOrderById = async (orderId: string): Promise<Order | null> => {
  const result = await rawGraphQLRequest<{ getOrder: Order | null }>(
    `query GetOrder($id: ID!) { getOrder(id: $id) { ${HISTORY_ORDER_FIELDS} } }`,
    { id: orderId },
  );
  return result.data?.getOrder ?? null;
};

/**
 * Consulta solo id/status/carId/updatedAt.
 * Úsalo en el polling de búsqueda para garantizar que PENDING→ACCEPTED se detecta.
 */
export const getOrderStatusById = async (orderId: string): Promise<Order | null> => {
  const result = await rawGraphQLRequest<{ getOrder: Order | null }>(
    `query GetOrderStatus($id: ID!) { getOrder(id: $id) { ${STATUS_POLL_FIELDS} } }`,
    { id: orderId },
  );
  return result.data?.getOrder ?? null;
};

export const subscribeToOrder = (
  orderId: string,
  onUpdate: (order: Order | null) => void,
): GqlSubscription =>
  gql(
    `subscription OnUpdateOrder($filter: ModelSubscriptionOrderFilterInput) {
      onUpdateOrder(filter: $filter) { ${HISTORY_ORDER_FIELDS} }
    }`,
    { filter: { id: { eq: orderId } } },
  ).subscribe({
    next: (event: unknown) => {
      const data = (event as { data?: { onUpdateOrder?: Order } }).data;
      onUpdate(data?.onUpdateOrder ?? null);
    },
    error: (err: unknown) => {
      if (__DEV__) console.warn('[GDX] subscribeToOrder error:', err);
      onUpdate(null);
    },
  });

export const updateOrderStatus = async (
  orderId: string,
  status: OrderStatus,
): Promise<Order> => {
  const result = await rawGraphQLRequest<{ updateOrder: Order | null }>(
    `mutation UpdateOrder($input: UpdateOrderInput!) {
      updateOrder(input: $input) { ${ORDER_FIELDS} }
    }`,
    { input: { id: orderId, status } },
  );
  const order = result.data?.updateOrder;
  if (!order) throw new Error('updateOrderStatus: sin datos en respuesta');
  return order;
};

/**
 * Fields that exist in the deployed AppSync Order schema.
 * Fields not in this list cause mutation rejection — skip them.
 */
const EXISTING_ORDER_PAYMENT_FIELDS = new Set([
  'paymentIntentId',
  'paymentStatus',
  'currency',
]);

const EXISTING_ORDER_FINANCIAL_FIELDS = new Set([
  'paymentProvider',
  'paymentIntentId',
  'paymentStatus',
  'currency',
  'amountAuthorizedCents',
  'amountCapturedCents',
  'platformFeeAmountCents',
  'providerEarningsAmountCents',
  'transferId',
  'payoutStatus',
  'payoutId',
  'refundAmountCents',
  'refundStatus',
  'paymentCapturedAt',
]);

/**
 * Attempt to update all financial fields.
 * If AppSync rejects due to missing schema fields (FieldUndefined),
 * retry with only the fields that exist in the current deployed schema.
 */
const retryableUpdateOrderFinancialState = async (
  allFields: Record<string, unknown>,
  orderId: string,
  allowedFields: Set<string>,
): Promise<Order> => {
  const input: Record<string, unknown> = { id: orderId };
  for (const [key, value] of Object.entries(allFields)) {
    if (value !== undefined && allowedFields.has(key)) {
      input[key] = value;
    }
  }

  const result = await rawGraphQLRequest<{ updateOrder: Order | null }>(
    `mutation UpdateOrder($input: UpdateOrderInput!) {
      updateOrder(input: $input) { ${HISTORY_ORDER_FIELDS} }
    }`,
    { input },
  );

  const order = result.data?.updateOrder;
  if (!order) throw new Error('updateOrderFinancialState: sin datos en respuesta');
  return order;
};

export const updateOrderFinancialState = async ({
  orderId,
  paymentProvider,
  paymentIntentId,
  paymentStatus,
  currency,
  amountAuthorizedCents,
  amountCapturedCents,
  platformFeeAmountCents,
  providerEarningsAmountCents,
  transferId,
  payoutStatus,
  payoutId,
  refundAmountCents,
  refundStatus,
  paymentCapturedAt,
}: UpdateOrderFinancialStateParams): Promise<Order> => {
  // First attempt: all known fields
  // If any field doesn't exist in deployed AppSync schema, fall back to safe set
  try {
    const input: Record<string, unknown> = { id: orderId };

    if (paymentProvider !== undefined) input.paymentProvider = paymentProvider;
    if (paymentIntentId !== undefined) input.paymentIntentId = paymentIntentId;
    if (paymentStatus !== undefined) input.paymentStatus = paymentStatus;
    if (currency !== undefined) input.currency = currency;
    if (amountAuthorizedCents !== undefined) input.amountAuthorizedCents = amountAuthorizedCents;
    if (amountCapturedCents !== undefined) input.amountCapturedCents = amountCapturedCents;
    if (platformFeeAmountCents !== undefined) input.platformFeeAmountCents = platformFeeAmountCents;
    if (providerEarningsAmountCents !== undefined) input.providerEarningsAmountCents = providerEarningsAmountCents;
    if (transferId !== undefined) input.transferId = transferId;
    if (payoutStatus !== undefined) input.payoutStatus = payoutStatus;
    if (payoutId !== undefined) input.payoutId = payoutId;
    if (refundAmountCents !== undefined) input.refundAmountCents = refundAmountCents;
    if (refundStatus !== undefined) input.refundStatus = refundStatus;
    if (paymentCapturedAt !== undefined) input.paymentCapturedAt = paymentCapturedAt;

    return await retryableUpdateOrderFinancialState(input, orderId, EXISTING_ORDER_FINANCIAL_FIELDS);
  } catch (firstError: unknown) {
    const message = firstError instanceof Error ? firstError.message : '';
    // FieldUndefined means the schema is missing some fields — retry with safe subset
    if (message.includes('FieldUndefined') || message.includes('is undefined')) {
      const safeInput: Record<string, unknown> = { id: orderId };
      if (paymentIntentId !== undefined) safeInput.paymentIntentId = paymentIntentId;
      if (paymentStatus !== undefined) safeInput.paymentStatus = paymentStatus;
      if (currency !== undefined) safeInput.currency = currency;

      if (__DEV__) {
        console.warn('[updateOrderFinancialState] schema missing fields, retrying with:', Object.keys(safeInput).filter(k => k !== 'id').join(', '));
      }

      return await retryableUpdateOrderFinancialState(safeInput, orderId, EXISTING_ORDER_PAYMENT_FIELDS);
    }
    throw firstError;
  }
};

export const authorizeOrderPayment = async ({
  orderId,
  paymentIntentId,
  amountAuthorizedCents,
  currency = 'MXN',
  paymentProvider = 'STRIPE',
}: {
  orderId: string;
  paymentIntentId: string;
  amountAuthorizedCents: number;
  currency?: string;
  paymentProvider?: string;
}): Promise<Order> =>
  updateOrderFinancialState({
    orderId,
    paymentProvider,
    paymentIntentId,
    paymentStatus: 'AUTHORIZED',
    currency,
    amountAuthorizedCents,
    amountCapturedCents: null,
    platformFeeAmountCents: null,
    providerEarningsAmountCents: null,
    transferId: null,
    payoutStatus: 'NOT_REQUESTED',
    payoutId: null,
    refundAmountCents: null,
    refundStatus: 'NONE',
    paymentCapturedAt: null,
  });

export const captureOrderPayment = async ({
  orderId,
  paymentIntentId,
  amountAuthorizedCents,
  amountCapturedCents,
  platformFeeAmountCents,
  providerEarningsAmountCents,
  transferId,
  currency = 'MXN',
  paymentProvider = 'STRIPE',
  paymentCapturedAt = new Date().toISOString(),
}: {
  orderId: string;
  paymentIntentId: string;
  amountAuthorizedCents: number;
  amountCapturedCents: number;
  platformFeeAmountCents: number;
  providerEarningsAmountCents: number;
  transferId?: string | null;
  currency?: string;
  paymentProvider?: string;
  paymentCapturedAt?: string;
}): Promise<Order> =>
  updateOrderFinancialState({
    orderId,
    paymentProvider,
    paymentIntentId,
    paymentStatus: 'CAPTURED',
    currency,
    amountAuthorizedCents,
    amountCapturedCents,
    platformFeeAmountCents,
    providerEarningsAmountCents,
    transferId: transferId ?? null,
    payoutStatus: 'PENDING',
    paymentCapturedAt,
  });

export const failOrderPayment = async ({
  orderId,
  paymentIntentId,
  currency = 'MXN',
  paymentProvider = 'STRIPE',
}: {
  orderId: string;
  paymentIntentId?: string | null;
  currency?: string;
  paymentProvider?: string;
}): Promise<Order> =>
  updateOrderFinancialState({
    orderId,
    paymentProvider,
    paymentIntentId: paymentIntentId ?? null,
    paymentStatus: 'FAILED',
    currency,
    amountAuthorizedCents: null,
    amountCapturedCents: null,
    platformFeeAmountCents: null,
    providerEarningsAmountCents: null,
    transferId: null,
    payoutStatus: 'NOT_REQUESTED',
    payoutId: null,
    refundAmountCents: null,
    refundStatus: 'NONE',
    paymentCapturedAt: null,
  });

export const refundOrderPayment = async ({
  orderId,
  refundAmountCents,
  refundStatus,
  paymentIntentId,
  paymentProvider = 'STRIPE',
  currency = 'MXN',
}: {
  orderId: string;
  refundAmountCents: number;
  refundStatus: RefundStatus;
  paymentIntentId?: string | null;
  paymentProvider?: string;
  currency?: string;
}): Promise<Order> =>
  updateOrderFinancialState({
    orderId,
    paymentProvider,
    paymentIntentId: paymentIntentId ?? null,
    paymentStatus: refundStatus === 'SUCCEEDED' ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
    currency,
    refundAmountCents,
    refundStatus,
  });

export const markOrderPayoutPending = async ({
  orderId,
  payoutId,
  paymentIntentId,
  paymentProvider = 'STRIPE',
  currency = 'MXN',
}: {
  orderId: string;
  payoutId?: string | null;
  paymentIntentId?: string | null;
  paymentProvider?: string;
  currency?: string;
}): Promise<Order> =>
  updateOrderFinancialState({
    orderId,
    paymentProvider,
    paymentIntentId: paymentIntentId ?? null,
    currency,
    payoutStatus: 'PENDING',
    payoutId: payoutId ?? null,
  });

export const acceptOrderAsDriver = async ({
  orderId,
  carId,
}: AcceptOrderAsDriverParams): Promise<Order> => {
  if (!carId.trim()) throw new Error('acceptOrderAsDriver: carId es obligatorio');
  const result = await rawGraphQLRequest<{ updateOrder: Order | null }>(
    `mutation UpdateOrder($input: UpdateOrderInput!) {
      updateOrder(input: $input) { ${ORDER_FIELDS} }
    }`,
    {
      input: {
        id: orderId,
        carId: carId.trim(),
        status: 'ACCEPTED',
      },
    },
  );
  const order = result.data?.updateOrder;
  if (!order) throw new Error('acceptOrderAsDriver: sin datos en respuesta');
  return order;
};

export const markOrderArrived = (orderId: string) => updateOrderStatus(orderId, 'ARRIVED');
export const startOrderTrip = (orderId: string) => updateOrderStatus(orderId, 'IN_PROGRESS');
export const completeOrderTrip = (orderId: string) => updateOrderStatus(orderId, 'COMPLETED');
export const cancelOrderTrip = (orderId: string) => updateOrderStatus(orderId, 'CANCELLED');

export const submitProviderFeedback = async ({
  orderId,
  rating,
  comment,
}: SubmitProviderFeedbackParams): Promise<Order> => {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    throw new Error('submitProviderFeedback: rating fuera de rango');

  const result = await rawGraphQLRequest<{ updateOrder: Order | null }>(
    `mutation UpdateOrder($input: UpdateOrderInput!) {
      updateOrder(input: $input) { ${HISTORY_ORDER_FIELDS} }
    }`,
    {
      input: {
        id: orderId,
        providerRating: rating,
        providerComment: comment ?? null,
        providerReviewedAt: new Date().toISOString(),
      },
    },
  );

  const order = result.data?.updateOrder;
  if (!order) throw new Error('submitProviderFeedback: sin datos en respuesta');

  return order;
};

export const submitPassengerFeedback = async ({
  orderId,
  rating,
  comment,
}: SubmitPassengerFeedbackParams): Promise<Order> => {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    throw new Error('submitPassengerFeedback: rating fuera de rango');

  const reviewedAt = new Date().toISOString();

  const result = await rawGraphQLRequest<{ updateOrder: Order | null }>(
    `mutation UpdateOrder($input: UpdateOrderInput!) {
      updateOrder(input: $input) { ${HISTORY_ORDER_FIELDS} }
    }`,
    {
      input: {
        id: orderId,
        providerRating: rating,
        providerComment: comment ?? null,
        providerReviewedAt: reviewedAt,
      },
    },
  );

  const order = result.data?.updateOrder;
  if (!order) throw new Error('submitPassengerFeedback: sin datos en respuesta');

  return order;
};

export const submitTip = async (orderId: string, tipAmount: number): Promise<Order> => {
  if (!Number.isFinite(tipAmount) || tipAmount <= 0)
    throw new Error('submitTip: tipAmount debe ser mayor a 0');

  const result = await rawGraphQLRequest<{ updateOrder: Order | null }>(
    `mutation UpdateOrder($input: UpdateOrderInput!) {
      updateOrder(input: $input) { ${HISTORY_ORDER_FIELDS} }
    }`,
    { input: { id: orderId, tipAmount } },
  );

  const order = result.data?.updateOrder;
  if (!order) throw new Error('submitTip: sin datos en respuesta');

  return order;
};

export const createMessage = async ({
  orderId,
  senderId,
  senderRole,
  content,
  iv,
}: CreateMessageParams): Promise<Message> => {
  const result = await rawGraphQLRequest<{ createMessage: Message | null }>(
    `mutation CreateMessage($input: CreateMessageInput!) {
      createMessage(input: $input) { ${MESSAGE_FIELDS} }
    }`,
    {
      input: {
        orderId,
        senderId,
        senderRole,
        content,
        iv,
      },
    },
  );

  const created = normalizeMessage(result.data?.createMessage);
  if (!created) throw new Error('createMessage: sin datos en respuesta');
  return created;
};

export const sendPassengerMessage = async ({
  orderId,
  text,
  senderRole = 'PASSENGER',
}: SendPassengerMessageParams): Promise<Message> => {
  const currentUser = await getCurrentUser().catch(() => null);
  const senderId = currentUser?.userId;
  if (!senderId) {
    throw new Error('sendPassengerMessage: no hay usuario autenticado');
  }

  const key = deriveKey(orderId);
  const encrypted = encryptMessage(text, key);

  return createMessage({
    orderId,
    senderId,
    senderRole,
    content: encrypted.ciphertext,
    iv: encrypted.iv,
  });
};

export const listOrderMessages = async (orderId: string): Promise<Message[]> => {
  const listByOrderId = async () => {
    let result: GraphQLResponse<{
      messagesByOrderId?: { items: Message[] };
      listMessages?: { items: Message[] };
    }>;

    try {
      result = await rawGraphQLRequest<{
        messagesByOrderId?: { items: Message[] };
        listMessages?: { items: Message[] };
      }>(
        `query MessagesByOrderId($orderId: ID!) {
          messagesByOrderId(orderId: $orderId, sortDirection: ASC, limit: 100) {
            items { ${MESSAGE_FIELDS} }
          }
        }`,
        { orderId },
      );
    } catch (authError) {
      if (!isAuthorizationLikeError(authError)) {
        throw authError;
      }

      debugGraphQLLog('MESSAGES_BY_ORDER_AUTH_FALLBACK', {
        orderId,
        reason: extractGraphQLErrorMessage(authError),
      });

      result = await rawGraphQLRequest<{
        messagesByOrderId?: { items: Message[] };
        listMessages?: { items: Message[] };
      }>(
        `query MessagesByOrderId($orderId: ID!) {
          messagesByOrderId(orderId: $orderId, sortDirection: ASC, limit: 100) {
            items { ${MESSAGE_FIELDS} }
          }
        }`,
        { orderId },
      );
    }

    return (result.data?.messagesByOrderId?.items ?? []).map(normalizeMessage).filter((item): item is Message => item !== null);
  };

  const listByFilter = async () => {
    let result: GraphQLResponse<{ listMessages?: { items: Message[] } }>;

    try {
      result = await rawGraphQLRequest<{ listMessages?: { items: Message[] } }>(
        `query ListMessages($filter: ModelMessageFilterInput) {
          listMessages(filter: $filter) {
            items { ${MESSAGE_FIELDS} }
          }
        }`,
        {
          filter: {
            orderId: { eq: orderId },
          },
        },
      );
    } catch (authError) {
      if (!isAuthorizationLikeError(authError)) {
        throw authError;
      }

      debugGraphQLLog('LIST_MESSAGES_AUTH_FALLBACK', {
        orderId,
        reason: extractGraphQLErrorMessage(authError),
      });

      result = await rawGraphQLRequest<{ listMessages?: { items: Message[] } }>(
        `query ListMessages($filter: ModelMessageFilterInput) {
          listMessages(filter: $filter) {
            items { ${MESSAGE_FIELDS} }
          }
        }`,
        {
          filter: {
            orderId: { eq: orderId },
          },
        },
      );
    }

    return (result.data?.listMessages?.items ?? []).map(normalizeMessage).filter((item): item is Message => item !== null);
  };

  try {
    return await listByOrderId();
  } catch (firstError) {
    debugGraphQLLog('LIST_MESSAGES_FALLBACK', {
      reason: 'messagesByOrderId_failed',
      orderId,
      error: extractGraphQLErrorMessage(firstError),
    });
    try {
      return await listByFilter();
    } catch (secondError) {
      debugGraphQLLog('LIST_MESSAGES_FILTER_FALLBACK', {
        reason: 'listMessages_filter_failed',
        orderId,
        error: extractGraphQLErrorMessage(secondError),
      });
      throw secondError;
    }
  }
};

export const listDecryptedOrderMessages = async (
  orderId: string,
): Promise<DecryptedOrderMessage[]> => {
  const messages = await listOrderMessages(orderId);
  const key = deriveKey(orderId);

  return messages.map((message) => ({
    ...message,
    plaintext: decryptMessage(message.content, message.iv, key),
  }));
};

export const subscribeToOrderMessages = (
  orderId: string,
  onMessage: (message: Message | null) => void,
): GqlSubscription => {
  let activeSubscription: { unsubscribe: () => void } | null = null;

  const subscribe = (authMode: GraphQLAuthMode) => {
    activeSubscription = gql(
      `subscription OnCreateMessage($orderId: ID!) {
        onCreateMessage(filter: { orderId: { eq: $orderId } }) { ${MESSAGE_FIELDS} }
      }`,
      { orderId },
      authMode,
    ).subscribe({
      next: (event: unknown) => {
        const data = (event as { data?: { onCreateMessage?: Message } }).data;
        onMessage(normalizeMessage(data?.onCreateMessage ?? null));
      },
      error: (error: unknown) => {
        const errorMessage = extractGraphQLErrorMessage(error);
        debugGraphQLLog('SUBSCRIPTION_CREATE_MESSAGE_ERROR', {
          orderId,
          authMode,
          error: errorMessage,
        });

        onMessage(null);
      },
    });
  };

  subscribe(AUTH_MODE);

  return {
    unsubscribe: () => {
      activeSubscription?.unsubscribe();
    },
  };
};

const normalizeUserId = (candidate: string | null | undefined): string | null => {
  const normalized = candidate?.trim();
  return normalized ? normalized : null;
};

const resolveCurrentUserId = async (): Promise<string> => {
  const currentUser = await getCurrentUser().catch(() => null);
  const userId = normalizeUserId(currentUser?.userId) ?? normalizeUserId(currentUser?.username);
  if (!userId) throw new Error('No hay usuario autenticado');
  return userId;
};

export const createPaymentTransaction = async (
  input: CreatePaymentTransactionInput,
): Promise<string> => {
  const result = await rawGraphQLRequest<{ createPaymentTransaction: { id: string } | null }>(
    `mutation CreatePaymentTransaction($input: CreatePaymentTransactionInput!) {
      createPaymentTransaction(input: $input) { id }
    }`,
    { input },
  );

  const createdId = result.data?.createPaymentTransaction?.id;
  if (!createdId) {
    throw new Error('createPaymentTransaction: sin datos en respuesta');
  }

  return createdId;
};

export const createLedgerEntry = async (input: CreateLedgerEntryInput): Promise<string> => {
  const result = await rawGraphQLRequest<{ createLedgerEntry: { id: string } | null }>(
    `mutation CreateLedgerEntry($input: CreateLedgerEntryInput!) {
      createLedgerEntry(input: $input) { id }
    }`,
    { input },
  );

  const createdId = result.data?.createLedgerEntry?.id;
  if (!createdId) {
    throw new Error('createLedgerEntry: sin datos en respuesta');
  }

  return createdId;
};

export const createLedgerEntriesBatch = async (
  entries: CreateLedgerEntryInput[],
): Promise<string[]> => {
  if (!entries.length) return [];

  const createdIds: string[] = [];
  for (const entry of entries) {
    const createdId = await createLedgerEntry(entry);
    createdIds.push(createdId);
  }

  return createdIds;
};

export const createPayout = async (input: CreatePayoutInput): Promise<string> => {
  const result = await rawGraphQLRequest<{ createPayout: { id: string } | null }>(
    `mutation CreatePayout($input: CreatePayoutInput!) {
      createPayout(input: $input) { id }
    }`,
    { input },
  );

  const createdId = result.data?.createPayout?.id;
  if (!createdId) {
    throw new Error('createPayout: sin datos en respuesta');
  }

  return createdId;
};

export const createWebhookEvent = async (input: CreateWebhookEventInput): Promise<string> => {
  const result = await rawGraphQLRequest<{ createWebhookEvent: { id: string } | null }>(
    `mutation CreateWebhookEvent($input: CreateWebhookEventInput!) {
      createWebhookEvent(input: $input) { id }
    }`,
    { input },
  );

  const createdId = result.data?.createWebhookEvent?.id;
  if (!createdId) {
    throw new Error('createWebhookEvent: sin datos en respuesta');
  }

  return createdId;
};

export const updateWebhookEventProcessing = async ({
  webhookEventId,
  processingStatus,
  processingAttempts,
  processedAt,
  deadLetteredAt,
  processingError,
}: {
  webhookEventId: string;
  processingStatus: WebhookProcessingStatus;
  processingAttempts?: number;
  processedAt?: string;
  deadLetteredAt?: string;
  processingError?: string;
}): Promise<void> => {
  const result = await rawGraphQLRequest<{ updateWebhookEvent: { id: string } | null }>(
    `mutation UpdateWebhookEvent($input: UpdateWebhookEventInput!) {
      updateWebhookEvent(input: $input) { id }
    }`,
    {
      input: {
        id: webhookEventId,
        processingStatus,
        processingAttempts,
        processedAt,
        deadLetteredAt,
        processingError,
      },
    },
  );

  if (!result.data?.updateWebhookEvent?.id) {
    throw new Error('updateWebhookEventProcessing: sin datos en respuesta');
  }
};

export const createAuditTrail = async (input: CreateAuditTrailInput): Promise<string> => {
  const result = await rawGraphQLRequest<{ createAuditTrail: { id: string } | null }>(
    `mutation CreateAuditTrail($input: CreateAuditTrailInput!) {
      createAuditTrail(input: $input) { id }
    }`,
    { input },
  );

  const createdId = result.data?.createAuditTrail?.id;
  if (!createdId) {
    throw new Error('createAuditTrail: sin datos en respuesta');
  }

  return createdId;
};

const createAdminNotificationRecord = async (
  input: CreateAdminNotificationInput,
): Promise<AdminNotificationRecord> => {
  const result = await rawGraphQLRequest<{ createAdminNotification: AdminNotificationRecord | null }>(
    `mutation CreateAdminNotification($input: CreateAdminNotificationInput!) {
      createAdminNotification(input: $input) {
        id
        type
        title
        message
        status
        userId
        createdAt
      }
    }`,
    { input },
  );

  const notification = result.data?.createAdminNotification;
  if (!notification?.id) {
    throw new Error('No fue posible crear la notificación en backend');
  }

  return notification;
};

export const createSupportIncident = async ({
  title,
  details,
  orderId,
  locationSummary,
}: CreateSupportIncidentInput): Promise<{ ticketId: string }> => {
  const userId = await resolveCurrentUserId();
  const normalizedTitle = title.trim();
  const normalizedDetails = details.trim();

  if (!normalizedTitle || !normalizedDetails) {
    throw new Error('Título y detalle son obligatorios para generar el reporte');
  }

  const messageParts = [
    `Usuario: ${userId}`,
    orderId ? `Orden: ${orderId}` : null,
    locationSummary ? `Ubicación: ${locationSummary}` : null,
    'Detalle:',
    normalizedDetails,
  ].filter(Boolean);

  const notification = await createAdminNotificationRecord({
    type: 'SUPPORT_INCIDENT',
    title: normalizedTitle,
    message: messageParts.join('\n'),
    status: 'OPEN',
    userId,
  });

  return { ticketId: notification.id };
};

export const listSupportIncidents = async (): Promise<SupportIncident[]> => {
  const userId = await resolveCurrentUserId();

  const result = await rawGraphQLRequest<{ listAdminNotifications: { items: AdminNotificationRecord[] } }>(
    `query ListSupportIncidents($filter: ModelAdminNotificationFilterInput, $limit: Int) {
      listAdminNotifications(filter: $filter, limit: $limit) {
        items {
          id
          type
          title
          message
          status
          userId
          createdAt
        }
      }
    }`,
    {
      limit: 100,
      filter: {
        type: { eq: 'SUPPORT_INCIDENT' },
        userId: { eq: userId },
      },
    },
  );

  const items = result.data?.listAdminNotifications?.items ?? [];

  return items
    .map((item) => ({
      id: item.id,
      title: item.title,
      status: item.status,
      details: item.message,
      createdAt: item.createdAt ?? null,
    }))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
};

export const syncTrustedContactsSnapshot = async (
  contacts: TrustedContactSnapshot[],
): Promise<void> => {
  const userId = await resolveCurrentUserId();
  const sanitized = contacts
    .map((contact) => ({ name: contact.name.trim(), phone: contact.phone.trim() }))
    .filter((contact) => contact.name && contact.phone)
    .slice(0, 5);

  await createAdminNotificationRecord({
    type: 'TRUSTED_CONTACTS_SNAPSHOT',
    title: 'Trusted contacts sync',
    message: JSON.stringify({ contacts: sanitized, syncedAt: new Date().toISOString() }),
    status: 'ACTIVE',
    userId,
  });
};

export const getTrustedContactsSnapshot = async (): Promise<TrustedContactSnapshot[] | null> => {
  const userId = await resolveCurrentUserId();

  const result = await rawGraphQLRequest<{ listAdminNotifications: { items: AdminNotificationRecord[] } }>(
    `query ListTrustedContactsSnapshots($filter: ModelAdminNotificationFilterInput, $limit: Int) {
      listAdminNotifications(filter: $filter, limit: $limit) {
        items {
          id
          type
          title
          message
          status
          userId
          createdAt
        }
      }
    }`,
    {
      limit: 25,
      filter: {
        type: { eq: 'TRUSTED_CONTACTS_SNAPSHOT' },
        userId: { eq: userId },
      },
    },
  );

  const items = result.data?.listAdminNotifications?.items ?? [];
  if (!items.length) return null;

  const latest = [...items].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0];
  if (!latest?.message) return null;

  try {
    const parsed = JSON.parse(latest.message) as { contacts?: TrustedContactSnapshot[] };
    if (!Array.isArray(parsed?.contacts)) return null;

    const sanitized = parsed.contacts
      .map((contact) => ({
        name: contact?.name?.trim() ?? '',
        phone: contact?.phone?.trim() ?? '',
      }))
      .filter((contact) => contact.name && contact.phone)
      .slice(0, 5);

    return sanitized;
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------------------
// SavedPlace — lugares guardados del usuario
// ---------------------------------------------------------------------------

const SAVED_PLACE_FIELDS = `
  id
  label
  address
  displayName
  latitude
  longitude
  icon
  userId
  sortIndex
  createdAtKey
  createdAt
  updatedAt
`;

export interface SavedPlace {
  id: string;
  label: string;
  address: string;
  displayName: string | null;
  latitude: number;
  longitude: number;
  icon: string | null;
  userId: string;
  sortIndex: number | null;
  createdAtKey: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

interface ListSavedPlacesResult {
  items: SavedPlace[];
  nextToken: string | null;
}

export const listSavedPlaces = async (
  limit = 50,
  nextToken: string | null = null,
): Promise<ListSavedPlacesResult> => {
  const userIdCandidates = await resolveUserIdCandidates();
  if (!userIdCandidates.length) return { items: [], nextToken: null };

  const queryByUserId = async (userId: string, token: string | null) => {
    try {
      const gsiResponse = await rawGraphQLRequest<{
        savedPlacesByUserIdAndSort: { items: SavedPlace[]; nextToken: string | null };
      }>(
        `query SavedPlacesByUserIdAndSort(
          $userId: ID!
          $limit: Int
          $nextToken: String
          $sortDirection: ModelSortDirection
        ) {
          savedPlacesByUserIdAndSort(
            userId: $userId
            sortDirection: $sortDirection
            limit: $limit
            nextToken: $nextToken
          ) {
            items { ${SAVED_PLACE_FIELDS} }
            nextToken
          }
        }`,
        { userId, limit, nextToken: token, sortDirection: 'ASC' },
      );
      const data = gsiResponse.data?.savedPlacesByUserIdAndSort;
      if (data && data.items) return data;
    } catch {
      // GSI no disponible, fallback a filtro
    }

    const response = await rawGraphQLRequest<{
      listSavedPlaces: { items: SavedPlace[]; nextToken: string | null };
    }>(
      `query ListSavedPlaces($limit: Int, $nextToken: String, $filter: ModelSavedPlaceFilterInput) {
        listSavedPlaces(limit: $limit, nextToken: $nextToken, filter: $filter) {
          items { ${SAVED_PLACE_FIELDS} }
          nextToken
        }
      }`,
      { limit, nextToken: token, filter: { userId: { eq: userId } } },
    );
    return response.data?.listSavedPlaces ?? { items: [], nextToken: null };
  };

  const pages = await Promise.all(
    userIdCandidates.map((userId) => queryByUserId(userId, nextToken)),
  );

  const merged = new Map<string, SavedPlace>();
  pages.forEach((page) => {
    page.items.forEach((item) => {
      if (item?.id) merged.set(item.id, item);
    });
  });

  const sorted = Array.from(merged.values()).sort((a, b) => {
    const aSort = a.sortIndex ?? 0;
    const bSort = b.sortIndex ?? 0;
    if (aSort !== bSort) return aSort - bSort;
    const aKey = a.createdAtKey ?? a.createdAt ?? '';
    const bKey = b.createdAtKey ?? b.createdAt ?? '';
    return bKey.localeCompare(aKey);
  });

  let primaryNextToken: string | null = null;
  for (const page of pages) {
    if (page.items.length > 0) {
      primaryNextToken = page.nextToken ?? null;
      break;
    }
  }

  return {
    items: sorted.slice(0, limit),
    nextToken: sorted.length < limit ? null : primaryNextToken,
  };
};

export const createSavedPlace = async (
  input: Pick<SavedPlace, 'label' | 'address' | 'latitude' | 'longitude'> & Partial<Pick<SavedPlace, 'displayName' | 'icon' | 'sortIndex' | 'createdAtKey'>>,
): Promise<SavedPlace> => {
  const userId = await resolveCurrentUserId();
  const now = new Date().toISOString();

  const result = await rawGraphQLRequest<{ createSavedPlace: SavedPlace | null }>(
    `mutation CreateSavedPlace($input: CreateSavedPlaceInput!) {
      createSavedPlace(input: $input) {
        ${SAVED_PLACE_FIELDS}
      }
    }`,
    {
      input: {
        label: input.label,
        address: input.address,
        displayName: input.displayName ?? input.label,
        latitude: input.latitude,
        longitude: input.longitude,
        icon: input.icon ?? null,
        userId,
        sortIndex: input.sortIndex ?? 0,
        createdAtKey: input.createdAtKey ?? now,
      },
    },
  );

  const created = result.data?.createSavedPlace;
  if (!created) throw new Error('createSavedPlace: sin datos en respuesta');
  return created;
};

export const updateSavedPlace = async (
  id: string,
  input: Partial<Pick<SavedPlace, 'label' | 'address' | 'displayName' | 'latitude' | 'longitude' | 'icon' | 'sortIndex'>>,
): Promise<SavedPlace> => {
  const result = await rawGraphQLRequest<{ updateSavedPlace: SavedPlace | null }>(
    `mutation UpdateSavedPlace($input: UpdateSavedPlaceInput!) {
      updateSavedPlace(input: $input) {
        ${SAVED_PLACE_FIELDS}
      }
    }`,
    { input: { id, ...input } },
  );

  const updated = result.data?.updateSavedPlace;
  if (!updated) throw new Error('updateSavedPlace: sin datos en respuesta');
  return updated;
};

export const deleteSavedPlace = async (id: string): Promise<void> => {
  const result = await rawGraphQLRequest<{ deleteSavedPlace: { id: string } | null }>(
    `mutation DeleteSavedPlace($input: DeleteSavedPlaceInput!) {
      deleteSavedPlace(input: $input) { id }
    }`,
    { input: { id } },
  );
  if (!result.data?.deleteSavedPlace) throw new Error('deleteSavedPlace: sin datos en respuesta');
};
