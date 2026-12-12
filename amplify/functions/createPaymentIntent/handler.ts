import type { APIGatewayProxyHandlerV2 } from 'aws-lambda';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { checkRateLimit } from '../_shared/rateLimiter';
import { createExpiryApi } from '../searchExpiry/api';
import { expire } from '../searchExpiry/runtime';

type CreatePaymentIntentRequest = {
  action?: 'create' | 'capture' | 'capturePenalty' | 'cancel' | 'expireSearch' | 'setup' | 'listPaymentMethods' | 'createConnectAccount' | 'createTransfer' | 'getDriverBalance' | 'listDriverPayouts';
  orderId?: string;
  tripId?: string;
  amountCents?: number;
  currency?: string;
  paymentIntentId?: string;
  amountToCaptureCents?: number;
  tipCents?: number;
  paymentMethodId?: string;
  customerId?: string;
  customerEmail?: string;
  customerName?: string;
  providerId?: string;
  email?: string;
  country?: string;
  limit?: number;
  startingAfter?: string;
};

type StripePaymentIntentResponse = {
  id?: string;
  client_secret?: string;
  status?: string;
  amount?: number;
  amount_received?: number;
  currency?: string;
  metadata?: Record<string, string>;
};

type StripeCustomerResponse = {
  id?: string;
  invoice_settings?: {
    default_payment_method?: string | { id?: string | null } | null;
  } | null;
};

type StripePaymentMethodCardResponse = {
  brand?: string;
  last4?: string;
  exp_month?: number;
  exp_year?: number;
  funding?: string;
  country?: string;
};

type StripePaymentMethodResponse = {
  id?: string;
  type?: string;
  card?: StripePaymentMethodCardResponse | null;
  billing_details?: {
    name?: string;
  } | null;
};

type StripePaymentMethodsListResponse = {
  data?: StripePaymentMethodResponse[];
};

type StripeSavedPaymentMethod = {
  id: string;
  brand: string;
  last4: string;
  expMonth: number | null;
  expYear: number | null;
  isDefault: boolean;
  funding: string | null;
  country: string | null;
  billingName: string | null;
};

type StripeEphemeralKeyResponse = {
  secret?: string;
};

type StripeSetupIntentResponse = {
  id?: string;
  client_secret?: string;
  status?: string;
};

type StripeConnectAccountResponse = {
  id?: string;
  charges_enabled?: boolean;
  payouts_enabled?: boolean;
  details_submitted?: boolean;
  capabilities?: {
    transfers?: string;
    card_payments?: string;
  };
  external_accounts?: {
    data?: Array<{
      id?: string;
      last4?: string;
      bank_name?: string;
    }>;
  };
};

type StripeAccountLinkResponse = {
  url?: string;
  created?: number;
  expires_at?: number;
};

type StripeTransferResponse = {
  id?: string;
  amount?: number;
  currency?: string;
  destination?: string;
  status?: string;
  created?: number;
};

type StripeBalanceResponse = {
  available?: Array<{
    amount?: number;
    currency?: string;
    source_types?: {
      card_payments?: number;
    };
  }>;
  pending?: Array<{
    amount?: number;
    currency?: string;
    arrival_block_date?: number;
  }>;
};

type StripePayoutListResponse = {
  data?: Array<{
    id?: string;
    amount?: number;
    currency?: string;
    status?: string;
    arrival_date?: number;
    created?: number;
    failure_code?: string;
    failure_message?: string;
  }>;
  has_more?: boolean;
};

type ProviderLookup = {
  getProvider?: {
    id?: string | null;
    stripeAccountId?: string | null;
    stripeAccountStatus?: string | null;
    stripeChargesEnabled?: boolean | null;
    stripePayoutsEnabled?: boolean | null;
    stripeDetailsSubmitted?: boolean | null;
    userId?: string | null;
    pendingPayoutCents?: number | null;
  } | null;
};

type ProviderByUserLookup = {
  listProviders?: {
    items?: Array<{
      id?: string | null;
      stripeAccountId?: string | null;
      stripeAccountStatus?: string | null;
      stripeChargesEnabled?: boolean | null;
      stripePayoutsEnabled?: boolean | null;
      userId?: string | null;
      pendingPayoutCents?: number | null;
    } | null> | null;
  } | null;
};

type ProviderByUserResult = {
  id: string;
  stripeAccountId: string | null;
  stripeAccountStatus: string | null;
  stripeChargesEnabled: boolean | null;
  stripePayoutsEnabled: boolean | null;
  userId: string | null;
  pendingPayoutCents: number | null;
} | null;

type OrderWithProviderLookup = {
  getOrder?: {
    id?: string | null;
    status?: string | null;
    paymentStatus?: string | null;
    amountAuthorizedCents?: number | null;
    amountCapturedCents?: number | null;
    providerEarningsAmountCents?: number | null;
    platformFeeAmountCents?: number | null;
    fareTotal?: number | null;
    currency?: string | null;
    carId?: string | null;
    transferId?: string | null;
  } | null;
};

type CarLookup = {
  getCar?: {
    id?: string | null;
    userId?: string | null;
  } | null;
};

type VerifiedClaims = {
  sub: string;
  email?: string;
  name?: string;
  preferred_username?: string;
};

type GraphQLPayload<TData> = {
  data?: TData;
  errors?: Array<{ message?: string }>;
};

type OrderCaptureLookup = {
  getOrder?: {
    id?: string | null;
    status?: string | null;
    paymentStatus?: string | null;
    amountAuthorizedCents?: number | null;
    fareTotal?: number | null;
    userId?: string | null;
    type?: string | null;
    originLatitude?: number | null;
    originLongitude?: number | null;
    destLatitude?: number | null;
    destLongitude?: number | null;
    scheduledFor?: string | null;
  } | null;
};

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
const STRIPE_API_VERSION = process.env.STRIPE_API_VERSION ?? '2024-06-20';

const extractStripeAccountPrefix = (key: string | undefined): string | null => {
  if (!key) return null;
  const match = key.match(/^(?:pk|sk)_(?:test|live)_(51[A-Za-z0-9]+)/);
  if (!match) return null;
  // Solo los primeros 17 chars (5 + 16 del account id) son estables por cuenta;
  // el resto es específico de cada key y varía entre pk/sk de la misma cuenta.
  // Ej: pk 51U8aL30VObZo6PE02zA... y sk 51U8aL30VObZo6PE0sTn... comparten 51U8aL30VObZo6PE0 (17).
  return match[1].slice(0, 17);
};

const GRAPHQL_ENDPOINT = process.env.GRAPHQL_ENDPOINT;
const GRAPHQL_API_KEY = process.env.GRAPHQL_API_KEY;
const CANCEL_PENALTY_BPS = Math.max(1, Math.min(10000, Number.parseInt(process.env.CANCEL_PENALTY_BPS ?? '2000', 10) || 2000));
const COGNITO_USER_POOL_ID = process.env.COGNITO_USER_POOL_ID;
const COGNITO_USER_POOL_CLIENT_ID = process.env.COGNITO_USER_POOL_CLIENT_ID;

// ─── Tarifa autoritativa del servidor (MXN) ─────────────────────────────────
// El cliente nunca es autoridad de precio: el mínimo y el rango permitido
// se validan aquí antes de crear el PaymentIntent.
const MIN_FARE_MXN = 38;
const MIN_FARE_CENTS = MIN_FARE_MXN * 100;
const FARE_BASE = 24;
const FARE_PER_KM = 8;
const FARE_PER_MIN = 2;
const RIDE_TYPE_MULTIPLIER: Record<string, number> = {
  'Go Taxi': 1,
  'Go Select': 1.15,
  'Go Deluxe': 1.35,
  'Go Crew': 1.25,
  'Go Moto': 0.85,
  'Go Green': 1.1,
};
// Rango de ajuste permitido en la app: -10% a +20% (con 1 MXN de tolerancia por redondeo).
const QUOTE_TOLERANCE_LOWER = 0.9;
const QUOTE_TOLERANCE_UPPER = 1.2;
const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY;

const ALLOWED_ORIGINS =
  process.env.PAYMENTS_ALLOWED_ORIGINS
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean) ?? [];

const idTokenVerifier =
  COGNITO_USER_POOL_ID && COGNITO_USER_POOL_CLIENT_ID
    ? CognitoJwtVerifier.create({
        userPoolId: COGNITO_USER_POOL_ID,
        clientId: COGNITO_USER_POOL_CLIENT_ID,
        tokenUse: 'id',
      })
    : null;

const accessTokenVerifier =
  COGNITO_USER_POOL_ID && COGNITO_USER_POOL_CLIENT_ID
    ? CognitoJwtVerifier.create({
        userPoolId: COGNITO_USER_POOL_ID,
        clientId: COGNITO_USER_POOL_CLIENT_ID,
        tokenUse: 'access',
      })
    : null;

const json = (statusCode: number, body: Record<string, unknown>) => ({
  statusCode,
  headers: {
    'content-type': 'application/json',
  },
  body: JSON.stringify(body),
});

const getRawBody = (body: string | null | undefined, isBase64Encoded?: boolean): string => {
  if (!body) return '';
  if (!isBase64Encoded) return body;
  return Buffer.from(body, 'base64').toString('utf8');
};

const getOrigin = (event: Parameters<APIGatewayProxyHandlerV2>[0]): string | null => {
  const origin = event.headers?.origin ?? event.headers?.Origin;
  if (!origin) return null;
  const normalized = origin.trim();
  return normalized || null;
};

const isAllowedOrigin = (origin: string | null): boolean => {
  if (!origin) return true;
  if (!ALLOWED_ORIGINS.length) return true;
  return ALLOWED_ORIGINS.includes(origin);
};

const getBearerToken = (authorizationHeader: string | undefined): string | null => {
  if (!authorizationHeader) return null;
  const normalized = authorizationHeader.trim();
  if (!normalized.toLowerCase().startsWith('bearer ')) return null;
  const token = normalized.slice(7).trim();
  return token || null;
};

const verifyCognitoToken = async (token: string): Promise<VerifiedClaims> => {
  if (!idTokenVerifier || !accessTokenVerifier) {
    throw new Error('Missing Cognito verifier configuration');
  }

  try {
    const verified = await idTokenVerifier.verify(token);
    return extractVerifiedClaims(verified);
  } catch {
    // Fall through and try access token verifier.
  }

  try {
    const verified = await accessTokenVerifier.verify(token);
    return extractVerifiedClaims(verified);
  } catch {
    throw new Error('Invalid authentication token');
  }
};

const extractVerifiedClaims = (value: unknown): VerifiedClaims => {
  const candidate = value as Record<string, unknown>;
  const sub = typeof candidate.sub === 'string' ? candidate.sub : '';
  if (!sub) {
    throw new Error('Verified token missing sub claim');
  }

  return {
    sub,
    email: typeof candidate.email === 'string' ? candidate.email : undefined,
    name: typeof candidate.name === 'string' ? candidate.name : undefined,
    preferred_username:
      typeof candidate.preferred_username === 'string' ? candidate.preferred_username : undefined,
  };
};

const normalizeCurrency = (currency: string | undefined): string => {
  const normalized = currency?.trim().toLowerCase();
  if (!normalized) return 'mxn';
  return normalized;
};

const buildStripePayload = ({
  orderId,
  tripId,
  amountCents,
  currency,
  customerId,
  paymentMethodId,
}: Required<Pick<CreatePaymentIntentRequest, 'orderId' | 'amountCents'>> & {
  tripId?: string;
  currency?: string;
  customerId?: string;
  paymentMethodId?: string;
}): URLSearchParams => {
  const params = new URLSearchParams();
  params.set('amount', String(amountCents));
  params.set('currency', normalizeCurrency(currency));
  params.set('capture_method', 'manual');
  params.set('automatic_payment_methods[enabled]', 'true');
  params.set('automatic_payment_methods[allow_redirects]', 'never');
  params.set('metadata[orderId]', orderId);

  if (!paymentMethodId?.trim()) {
    params.set('statement_descriptor', 'GODELUXE');
  }

  if (customerId?.trim()) {
    params.set('customer', customerId.trim());
  }

  if (paymentMethodId?.trim()) {
    params.set('payment_method', paymentMethodId.trim());
    params.set('confirm', 'true');
  } else {
    params.set('confirm', 'false');
  }

  if (tripId?.trim()) {
    params.set('metadata[tripId]', tripId.trim());
  }

  return params;
};

const buildStripeSetupPayload = ({
  customerId,
  orderId,
  tripId,
  customerEmail,
  customerName,
}: {
  customerId: string;
  orderId?: string;
  tripId?: string;
  customerEmail?: string;
  customerName?: string;
}): URLSearchParams => {
  const params = new URLSearchParams();
  params.set('customer', customerId);
  params.set('usage', 'off_session');
  params.set('payment_method_types[0]', 'card');

  if (orderId?.trim()) {
    params.set('metadata[orderId]', orderId.trim());
  }

  if (tripId?.trim()) {
    params.set('metadata[tripId]', tripId.trim());
  }

  if (customerEmail?.trim()) {
    params.set('metadata[email]', customerEmail.trim());
  }

  if (customerName?.trim()) {
    params.set('metadata[name]', customerName.trim());
  }

  return params;
};

const gqlRequest = async <TData>(query: string, variables: Record<string, unknown>): Promise<TData> => {
  if (!GRAPHQL_ENDPOINT || !GRAPHQL_API_KEY) {
    throw new Error('Missing GRAPHQL_ENDPOINT or GRAPHQL_API_KEY env vars');
  }

  const response = await fetch(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': GRAPHQL_API_KEY,
    },
    body: JSON.stringify({ query, variables }),
  });

  let payload: GraphQLPayload<TData>;
  try {
    payload = (await response.json()) as GraphQLPayload<TData>;
  } catch {
    throw new Error('GraphQL: respuesta JSON inválida');
  }

  if (!response.ok || payload.errors?.length) {
    const message = payload.errors?.map((item) => item.message).filter(Boolean).join(' | ');
    throw new Error(message || `GraphQL HTTP ${response.status}`);
  }

  if (!payload.data) {
    throw new Error('GraphQL response without data');
  }

  return payload.data;
};

const getOrderById = async (
  orderId: string,
): Promise<{
  id: string;
  status: string;
  paymentStatus?: string | null;
  amountAuthorizedCents?: number | null;
  fareTotal?: number | null;
  userId?: string | null;
  type?: string | null;
  originLatitude?: number | null;
  originLongitude?: number | null;
  destLatitude?: number | null;
  destLongitude?: number | null;
  scheduledFor?: string | null;
} | null> => {
  const data = await gqlRequest<OrderCaptureLookup>(
    `query GetOrderForCapture($id: ID!) {
      getOrder(id: $id) {
        id
        status
        paymentStatus
        amountAuthorizedCents
        fareTotal
        userId
        type
        originLatitude
        originLongitude
        destLatitude
        destLongitude
        scheduledFor
      }
    }`,
    { id: orderId },
  );

  const order = data.getOrder;
  if (!order?.id || !order.status) return null;

  return {
    id: order.id,
    status: order.status,
    paymentStatus: order.paymentStatus ?? null,
    amountAuthorizedCents: order.amountAuthorizedCents ?? null,
    fareTotal: order.fareTotal ?? null,
    userId: order.userId ?? null,
    type: order.type ?? null,
    originLatitude: order.originLatitude ?? null,
    originLongitude: order.originLongitude ?? null,
    destLatitude: order.destLatitude ?? null,
    destLongitude: order.destLongitude ?? null,
    scheduledFor: order.scheduledFor ?? null,
  };
};

/**
 * Recalcula la cotización autoritativa con Google Distance Matrix y las
 * constantes del servidor. Devuelve null si no se pudo calcular (la validación
 * de mínimo sigue aplicando).
 */
const fetchServerQuoteMxn = async (order: {
  type?: string | null;
  originLatitude?: number | null;
  originLongitude?: number | null;
  destLatitude?: number | null;
  destLongitude?: number | null;
}): Promise<number | null> => {
  if (!GOOGLE_MAPS_API_KEY) return null;

  const { originLatitude, originLongitude, destLatitude, destLongitude } = order;
  if (
    typeof originLatitude !== 'number' ||
    typeof originLongitude !== 'number' ||
    typeof destLatitude !== 'number' ||
    typeof destLongitude !== 'number'
  ) {
    return null;
  }

  const url =
    'https://maps.googleapis.com/maps/api/distancematrix/json' +
    `?origins=${originLatitude},${originLongitude}` +
    `&destinations=${destLatitude},${destLongitude}` +
    `&key=${GOOGLE_MAPS_API_KEY}`;

  const response = await fetch(url);
  const payload = (await response.json()) as {
    status?: string;
    rows?: Array<{
      elements?: Array<{
        status?: string;
        distance?: { value?: number };
        duration?: { value?: number };
      }>;
    }>;
  };

  const element = payload.rows?.[0]?.elements?.[0];
  if (payload.status !== 'OK' || element?.status !== 'OK') return null;

  const distanceMeters = element.distance?.value ?? 0;
  const durationSeconds = element.duration?.value ?? 0;
  const multiplier = RIDE_TYPE_MULTIPLIER[order.type ?? ''] ?? 1;
  const baseQuote = Math.max(
    MIN_FARE_MXN,
    FARE_BASE + (distanceMeters / 1000) * FARE_PER_KM + (durationSeconds / 60) * FARE_PER_MIN,
  );

  return Math.max(MIN_FARE_MXN, Math.round(baseQuote * multiplier));
};

const fetchStripeJson = async <T>(url: string, init: RequestInit): Promise<T> => {
  const response = await fetch(url, init);
  const responseText = await response.text();

  if (!response.ok) {
    throw new Error(responseText || `Stripe request failed (${response.status})`);
  }

  return JSON.parse(responseText) as T;
};

const createStripeCustomer = async (params: {
  email?: string;
  name?: string;
  metadata: Record<string, string>;
}): Promise<string> => {
  const body = new URLSearchParams();

  if (params.email?.trim()) {
    body.set('email', params.email.trim());
  }

  if (params.name?.trim()) {
    body.set('name', params.name.trim());
  }

  Object.entries(params.metadata).forEach(([key, value]) => {
    body.set(`metadata[${key}]`, value);
  });

  const customer = await fetchStripeJson<StripeCustomerResponse>('https://api.stripe.com/v1/customers', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': `customer:${params.metadata.userId}`,
    },
    body,
  });

  if (!customer.id) {
    throw new Error('Stripe customer creation failed');
  }

  return customer.id;
};

const fetchStripeCustomer = async (customerId: string): Promise<StripeCustomerResponse> => {
  return fetchStripeJson<StripeCustomerResponse>(
    `https://api.stripe.com/v1/customers/${encodeURIComponent(customerId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
        'Stripe-Version': STRIPE_API_VERSION,
      },
    },
  );
};

const isResourceMissingError = (error: unknown): boolean => {
  if (error instanceof Error && error.message.includes('resource_missing')) {
    return true;
  }
  return false;
};

interface ListStripeMethodsResult {
  methods: StripeSavedPaymentMethod[];
  customerExists: boolean;
}

const listStripePaymentMethods = async (customerId: string): Promise<ListStripeMethodsResult> => {
  try {
    const [customer, paymentMethods] = await Promise.all([
      fetchStripeCustomer(customerId),
      fetchStripeJson<StripePaymentMethodsListResponse>(
        `https://api.stripe.com/v1/payment_methods?customer=${encodeURIComponent(customerId)}&type=card&limit=10`,
        {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
          'Stripe-Version': STRIPE_API_VERSION,
        },
        },
      ),
    ]);

    const defaultPaymentMethodId =
      typeof customer.invoice_settings?.default_payment_method === 'string'
        ? customer.invoice_settings.default_payment_method
        : customer.invoice_settings?.default_payment_method?.id ?? null;

    const methods = (paymentMethods.data ?? [])
    .filter((method): method is StripePaymentMethodResponse => Boolean(method?.id && method?.card))
    .map((method) => ({
      id: method.id as string,
      brand: method.card?.brand ?? 'card',
      last4: method.card?.last4 ?? '',
      expMonth: typeof method.card?.exp_month === 'number' ? method.card?.exp_month : null,
      expYear: typeof method.card?.exp_year === 'number' ? method.card?.exp_year : null,
      isDefault: method.id === defaultPaymentMethodId,
      funding: method.card?.funding ?? null,
      country: method.card?.country ?? null,
      billingName: method.billing_details?.name ?? null,
    }))
    .sort((left, right) => Number(right.isDefault) - Number(left.isDefault));

    return { methods, customerExists: true };
  } catch (error) {
    if (isResourceMissingError(error)) {
      return { methods: [], customerExists: false };
    }
    throw error;
  }
};

const createStripeEphemeralKey = async (customerId: string): Promise<string> => {
  const ephemeralKey = await fetchStripeJson<StripeEphemeralKeyResponse>('https://api.stripe.com/v1/ephemeral_keys', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': STRIPE_API_VERSION,
    },
    body: new URLSearchParams({ customer: customerId }),
  });

  if (!ephemeralKey.secret) {
    throw new Error('Stripe ephemeral key creation failed');
  }

  return ephemeralKey.secret;
};

const createStripeSetupIntent = async (params: {
  customerId: string;
  orderId?: string;
  tripId?: string;
  customerEmail?: string;
  customerName?: string;
}): Promise<StripeSetupIntentResponse> => {
  const body = buildStripeSetupPayload(params);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (params.orderId) {
    headers['Idempotency-Key'] = `setup:${params.orderId}`;
  }
  return fetchStripeJson<StripeSetupIntentResponse>('https://api.stripe.com/v1/setup_intents', {
    method: 'POST',
    headers,
    body,
  });
};

const normalizeAmountCents = (value: number | undefined): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(1, Math.round(value));
};

const fetchStripePaymentIntent = async (
  paymentIntentId: string,
): Promise<StripePaymentIntentResponse> => {
  const response = await fetch(
    `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      },
    },
  );

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(responseText || `Failed to fetch payment intent (${response.status})`);
  }

  return JSON.parse(responseText) as StripePaymentIntentResponse;
};

const createStripeConnectAccount = async (params: {
  email: string;
  country: string;
  metadata: Record<string, string>;
}): Promise<StripeConnectAccountResponse> => {
  const body = new URLSearchParams();
  body.set('type', 'express');
  body.set('country', params.country);
  body.set('email', params.email);
  body.set('capabilities[transfers][requested]', 'true');
  body.set('capabilities[card_payments][requested]', 'true');

  Object.entries(params.metadata).forEach(([key, value]) => {
    body.set(`metadata[${key}]`, value);
  });

  const response = await fetch('https://api.stripe.com/v1/accounts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': `connect:${params.metadata.userId || params.email}`,
    },
    body,
  });

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(responseText || `Stripe Connect account creation failed (${response.status})`);
  }

  return JSON.parse(responseText) as StripeConnectAccountResponse;
};

const createStripeAccountLink = async (params: {
  accountId: string;
  refreshUrl: string;
  returnUrl: string;
  type?: 'account_onboarding' | 'account_update';
}): Promise<StripeAccountLinkResponse> => {
  const body = new URLSearchParams();
  body.set('account', params.accountId);
  body.set('refresh_url', params.refreshUrl);
  body.set('return_url', params.returnUrl);
  body.set('type', params.type ?? 'account_onboarding');

  const response = await fetch('https://api.stripe.com/v1/account_links', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': `account_link:${params.accountId}:${params.type ?? 'account_onboarding'}`,
    },
    body,
  });

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(responseText || `Stripe account link creation failed (${response.status})`);
  }

  return JSON.parse(responseText) as StripeAccountLinkResponse;
};

const fetchStripeConnectAccount = async (accountId: string): Promise<StripeConnectAccountResponse> => {
  const response = await fetch(
    `https://api.stripe.com/v1/accounts/${encodeURIComponent(accountId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      },
    },
  );

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(responseText || `Failed to fetch Stripe account (${response.status})`);
  }

  return JSON.parse(responseText) as StripeConnectAccountResponse;
};

const createStripeTransfer = async (params: {
  amountCents: number;
  currency: string;
  destinationAccountId: string;
  sourceTransaction?: string;
  metadata: Record<string, string>;
}): Promise<StripeTransferResponse> => {
  const body = new URLSearchParams();
  body.set('amount', String(params.amountCents));
  body.set('currency', params.currency.toLowerCase());
  body.set('destination', params.destinationAccountId);

  if (params.sourceTransaction) {
    body.set('source_transaction', params.sourceTransaction);
  }

  Object.entries(params.metadata).forEach(([key, value]) => {
    body.set(`metadata[${key}]`, value);
  });

  const response = await fetch('https://api.stripe.com/v1/transfers', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': `transfer:${params.metadata.orderId ?? Date.now()}`,
    },
    body,
  });

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(responseText || `Stripe transfer creation failed (${response.status})`);
  }

  return JSON.parse(responseText) as StripeTransferResponse;
};

const fetchStripeBalance = async (stripeAccountId: string): Promise<StripeBalanceResponse> => {
  const response = await fetch('https://api.stripe.com/v1/balance', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Stripe-Account': stripeAccountId,
    },
  });

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(responseText || `Failed to fetch Stripe balance (${response.status})`);
  }

  return JSON.parse(responseText) as StripeBalanceResponse;
};

const fetchStripePayouts = async (params: {
  stripeAccountId: string;
  limit?: number;
  startingAfter?: string;
}): Promise<StripePayoutListResponse> => {
  const queryParams = new URLSearchParams();
  queryParams.set('limit', String(params.limit ?? 20));

  if (params.startingAfter) {
    queryParams.set('starting_after', params.startingAfter);
  }

  const response = await fetch(
    `https://api.stripe.com/v1/payouts?${queryParams.toString()}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
        'Stripe-Account': params.stripeAccountId,
      },
    },
  );

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(responseText || `Failed to fetch Stripe payouts (${response.status})`);
  }

  return JSON.parse(responseText) as StripePayoutListResponse;
};

const getProviderById = async (providerId: string): Promise<ProviderLookup['getProvider']> => {
  const data = await gqlRequest<ProviderLookup>(
    `query GetProvider($id: ID!) {
      getProvider(id: $id) {
        id
        stripeAccountId
        stripeAccountStatus
        stripeChargesEnabled
        stripePayoutsEnabled
        stripeDetailsSubmitted
        userId
        pendingPayoutCents
      }
    }`,
    { id: providerId },
  );

  return data.getProvider ?? null;
};

const getProviderByUserId = async (userId: string): Promise<ProviderByUserResult> => {
  const data = await gqlRequest<ProviderByUserLookup>(
    `query GetProviderByUserId($filter: ModelProviderFilterInput, $limit: Int) {
      listProviders(filter: $filter, limit: $limit) {
        items {
          id
          stripeAccountId
          stripeAccountStatus
          stripeChargesEnabled
          stripePayoutsEnabled
          userId
          pendingPayoutCents
        }
      }
    }`,
    {
      filter: { userId: { eq: userId } },
      limit: 1,
    },
  );

  const found = data.listProviders?.items?.find((item) => Boolean(item?.id));
  if (!found?.id) return null;
  return {
    id: found.id,
    stripeAccountId: found.stripeAccountId ?? null,
    stripeAccountStatus: found.stripeAccountStatus ?? null,
    stripeChargesEnabled: found.stripeChargesEnabled ?? null,
    stripePayoutsEnabled: found.stripePayoutsEnabled ?? null,
    userId: found.userId ?? null,
    pendingPayoutCents: found.pendingPayoutCents ?? null,
  };
};

const getCarById = async (carId: string): Promise<CarLookup['getCar']> => {
  const data = await gqlRequest<CarLookup>(
    `query GetCar($id: ID!) {
      getCar(id: $id) {
        id
        userId
      }
    }`,
    { id: carId },
  );

  return data.getCar ?? null;
};

const getOrderWithFinancials = async (orderId: string): Promise<OrderWithProviderLookup['getOrder']> => {
  const data = await gqlRequest<OrderWithProviderLookup>(
    `query GetOrderWithFinancials($id: ID!) {
      getOrder(id: $id) {
        id
        status
        paymentStatus
        amountAuthorizedCents
        amountCapturedCents
        providerEarningsAmountCents
        platformFeeAmountCents
        fareTotal
        currency
        carId
        transferId
      }
    }`,
    { id: orderId },
  );

  return data.getOrder ?? null;
};

const updateProviderStripeFields = async (
  providerId: string,
  fields: {
    stripeAccountId?: string;
    stripeAccountStatus?: string;
    stripeChargesEnabled?: boolean;
    stripePayoutsEnabled?: boolean;
    stripeDetailsSubmitted?: boolean;
    stripeExternalAccountLast4?: string;
    stripeOnboardingCompletedAt?: string;
  },
): Promise<void> => {
  await gqlRequest(
    `mutation UpdateProviderStripe($input: UpdateProviderInput!) {
      updateProvider(input: $input) { id }
    }`,
    {
      input: {
        id: providerId,
        ...fields,
      },
    },
  );
};

const updateOrderTransferId = async (orderId: string, transferId: string): Promise<void> => {
  await gqlRequest(
    `mutation UpdateOrderTransfer($input: UpdateOrderInput!) {
      updateOrder(input: $input) { id }
    }`,
    {
      input: {
        id: orderId,
        transferId,
        payoutStatus: 'PENDING',
      },
    },
  );
};

const createPayoutRecord = async (params: {
  providerUserId: string;
  orderId?: string;
  transferId?: string;
  destinationAccountId: string;
  amountCents: number;
  currency: string;
  status: string;
}): Promise<void> => {
  await gqlRequest(
    `mutation CreatePayout($input: CreatePayoutInput!) {
      createPayout(input: $input) { id }
    }`,
    {
      input: {
        providerUserId: params.providerUserId,
        orderId: params.orderId,
        transferId: params.transferId,
        destinationAccountId: params.destinationAccountId,
        amountCents: params.amountCents,
        currency: params.currency,
        status: params.status,
        scheduledAt: new Date().toISOString(),
      },
    },
  );
};

const createPaymentTransactionForTransfer = async (params: {
  orderId: string;
  transferId: string;
  amountCents: number;
  currency: string;
  destinationAccountId: string;
}): Promise<void> => {
  await gqlRequest(
    `mutation CreatePaymentTransaction($input: CreatePaymentTransactionInput!) {
      createPaymentTransaction(input: $input) { id }
    }`,
    {
      input: {
        orderId: params.orderId,
        providerName: 'STRIPE',
        transactionType: 'TRANSFER_CREATED',
        transferId: params.transferId,
        idempotencyKey: `transfer:${params.orderId}`,
        amountCents: params.amountCents,
        currency: params.currency.toUpperCase(),
        status: 'PENDING',
        occurredAt: new Date().toISOString(),
        processedAt: new Date().toISOString(),
      },
    },
  );
};

const accumulatePendingPayout = async (userId: string, amountCents: number): Promise<void> => {
  const provider = await getProviderByUserId(userId);
  if (!provider?.id) return;

  const currentPending = await getProviderPendingBalance(provider.id);
  const newPending = (currentPending ?? 0) + amountCents;

  await gqlRequest(
    `mutation UpdateProviderPending($input: UpdateProviderInput!) {
      updateProvider(input: $input) { id }
    }`,
    {
      input: {
        id: provider.id,
        pendingPayoutCents: newPending,
      },
    },
  );
};

const getProviderPendingBalance = async (providerId: string): Promise<number | null> => {
  const data = await gqlRequest<{
    getProvider?: {
      pendingPayoutCents?: number | null;
    } | null;
  }>(
    `query GetProviderPending($id: ID!) {
      getProvider(id: $id) {
        pendingPayoutCents
      }
    }`,
    { id: providerId },
  );

  return data.getProvider?.pendingPayoutCents ?? null;
};

const getNextMonday = (): string => {
  const now = new Date();
  const dayOfWeek = now.getUTCDay();
  const daysUntilMonday = dayOfWeek === 0 ? 1 : (8 - dayOfWeek) % 7 || 7;
  const nextMonday = new Date(now);
  nextMonday.setUTCDate(now.getUTCDate() + daysUntilMonday);
  nextMonday.setUTCHours(0, 0, 0, 0);
  return nextMonday.toISOString();
};

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const origin = getOrigin(event);

  if (event.requestContext.http.method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'access-control-allow-origin': origin ?? '*',
        'access-control-allow-methods': 'POST,OPTIONS',
        'access-control-allow-headers': 'content-type,authorization,x-cognito-token',
      },
      body: '',
    };
  }

  if (!isAllowedOrigin(origin)) {
    return json(403, { error: 'Origin not allowed' });
  }

  // The client sends the Cognito JWT as Authorization: Bearer <token>.
  // X-Cognito-Token is kept as a fallback for older clients that may
  // still rely on the custom header.
  const cognitoToken =
    event.headers?.['x-cognito-token'] ?? event.headers?.['X-Cognito-Token'] ?? '';
  const authorizationHeader =
    event.headers?.authorization ?? event.headers?.Authorization;
  const bearerToken = getBearerToken(authorizationHeader);
  const token = cognitoToken || bearerToken || '';

  if (!token) {
    return json(401, { error: 'Missing authentication token' });
  }

  let claims: VerifiedClaims;
  try {
    claims = await verifyCognitoToken(token);
  } catch {
    return json(401, { error: 'Invalid authentication token' });
  }

  if (!STRIPE_SECRET_KEY) {
    return json(500, { error: 'Missing STRIPE_SECRET_KEY env var' });
  }

  const STRIPE_SECRET_KEY_PREFIX = STRIPE_SECRET_KEY.slice(0, 3);
  if (STRIPE_SECRET_KEY_PREFIX !== 'sk_') {
    console.error(`[bootstrap] Invalid STRIPE_SECRET_KEY prefix: "${STRIPE_SECRET_KEY_PREFIX}..."`);
    return json(503, { error: 'Stripe backend misconfigured' });
  }

  const rawBody = getRawBody(event.body, event.isBase64Encoded);
  if (!rawBody) {
    return json(400, { error: 'Missing request body' });
  }

  let parsedBody: CreatePaymentIntentRequest;
  try {
    parsedBody = JSON.parse(rawBody) as CreatePaymentIntentRequest;
  } catch {
    return json(400, { error: 'Invalid JSON payload' });
  }

  const action = parsedBody.action ?? 'create';
  const validActions = ['create', 'capture', 'capturePenalty', 'cancel', 'expireSearch', 'setup', 'listPaymentMethods', 'createConnectAccount', 'createTransfer', 'getDriverBalance', 'listDriverPayouts'];
  if (!validActions.includes(action)) {
    return json(400, { error: `Invalid action. Supported values: ${validActions.join(', ')}` });
  }

  // Rate limiting — per-user sliding window per action type
  const rateLimitTableName = process.env.RATE_LIMIT_TABLE_NAME;
  if (rateLimitTableName) {
    try {
      await checkRateLimit(rateLimitTableName, claims.sub, action);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : '';
      if (message.startsWith('Rate limit exceeded')) {
        return json(429, { error: message });
      }
      // Swallow non-rate-limit errors (e.g. DynamoDB unavailable) to avoid breaking payments
      console.error('[rateLimiter] Unexpected error:', message);
    }
  }

  if (action === 'expireSearch') {
    // Authentication and rate limiting above also cover the expiry operation.
    return await createExpiryApi({ verify: async () => ({ sub: claims.sub }), expirePayment: expire,
      delegate: async () => json(400, { code: 'INVALID_SEARCH_EXPIRY_REQUEST' }),
    })(event) as ReturnType<typeof json>;
  }

  const providedCustomerId = parsedBody.customerId?.trim() ?? '';
  const customerEmail = parsedBody.customerEmail?.trim() ?? claims.email ?? '';
  const customerName = parsedBody.customerName?.trim() ?? claims.name ?? claims.preferred_username ?? '';

  const resolveCustomerId = async (): Promise<string | null> => {
    if (providedCustomerId) {
      return providedCustomerId;
    }

    if (action === 'setup') {
      return createStripeCustomer({
        email: customerEmail || undefined,
        name: customerName || undefined,
        metadata: { userId: claims.sub },
      });
    }

    if (action === 'create') {
      const hasPaymentMethod = Boolean(parsedBody.paymentMethodId?.trim());
      if (hasPaymentMethod) {
        return null;
      }

      return createStripeCustomer({
        email: customerEmail || undefined,
        name: customerName || undefined,
        metadata: { userId: claims.sub },
      });
    }

    return null;
  };

  const setupOrderId = parsedBody.orderId?.trim();

  if (action === 'capture') {
    const paymentIntentId = parsedBody.paymentIntentId?.trim();
    if (!paymentIntentId) {
      return json(400, { error: 'paymentIntentId is required for capture' });
    }

    const orderId = parsedBody.orderId?.trim();

    let existingIntent: StripePaymentIntentResponse | null = null;

    try {
      existingIntent = await fetchStripePaymentIntent(paymentIntentId);

      const linkedOrderId = orderId || existingIntent.metadata?.orderId?.trim();
      if (!linkedOrderId) {
        return json(400, { error: 'orderId is required to capture payment' });
      }

      const linkedOrder = await getOrderById(linkedOrderId);
      if (!linkedOrder) {
        return json(404, { error: 'Linked order not found' });
      }

      if (linkedOrder.userId !== claims.sub) {
        return json(403, { error: 'Order does not belong to authenticated user' });
      }

      if (linkedOrder.status !== 'COMPLETED') {
        return json(409, {
          error: 'Payment can only be captured after the trip is completed',
          orderStatus: linkedOrder.status,
          paymentStatus: linkedOrder.paymentStatus ?? null,
        });
      }

      if (existingIntent.status === 'succeeded') {
        return json(200, {
          paymentIntentId,
          status: existingIntent.status,
          amountCapturedCents:
            typeof existingIntent.amount_received === 'number'
              ? Math.round(existingIntent.amount_received)
              : null,
          currency: existingIntent.currency?.toUpperCase() ?? null,
        });
      }
    } catch {
      // ignore and proceed to capture attempt
    }

    const amountToCaptureCents = normalizeAmountCents(parsedBody.amountToCaptureCents);
    const tipCents = normalizeAmountCents(parsedBody.tipCents);

    // Nunca capturar por debajo del piso tarifario del servidor.
    if (amountToCaptureCents && amountToCaptureCents < MIN_FARE_CENTS) {
      return json(400, { error: `Monto de captura menor a la tarifa minima (${MIN_FARE_MXN} MXN)` });
    }

    // If the requested amount (fare + tip) is greater than the original PI amount,
    // update the PI before capturing (tip support)
    if (amountToCaptureCents && existingIntent?.amount && amountToCaptureCents > existingIntent.amount) {
      try {
        const updateParams = new URLSearchParams();
        updateParams.set('amount', String(amountToCaptureCents));
        if (tipCents) {
          updateParams.set('metadata[tipCents]', String(tipCents));
          updateParams.set('metadata[originalAmount]', String(existingIntent.amount));
        }

        const updateResponse = await fetch(
          `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
              'Content-Type': 'application/x-www-form-urlencoded',
              'Idempotency-Key': `update:${paymentIntentId}:${amountToCaptureCents}`,
            },
          },
        );

        if (!updateResponse.ok) {
          const body = await updateResponse.text();
          console.error(`[capture] Failed to update PI amount: ${body.substring(0, 300)}`);
          return json(502, { error: 'Failed to update PI amount for tip', details: body.substring(0, 500) });
        }

        console.log(`[capture] Updated PI ${paymentIntentId} amount from ${existingIntent.amount} to ${amountToCaptureCents} (tip: ${tipCents ?? 0})`);
        existingIntent = await fetchStripePaymentIntent(paymentIntentId);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        console.error(`[capture] Failed to update PI: ${msg.substring(0, 300)}`);
        return json(502, { error: 'Stripe PI update failed', details: msg.substring(0, 500) });
      }
    }

    const captureParams = new URLSearchParams();
    if (amountToCaptureCents) {
      captureParams.set('amount_to_capture', String(amountToCaptureCents));
    }

    const captureResponse = await fetch(
      `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `capture:${paymentIntentId}`,
        },
        body: captureParams,
      },
    );

    const captureResponseText = await captureResponse.text();
    if (!captureResponse.ok) {
      return json(captureResponse.status, {
        error: 'Stripe payment intent capture failed',
        details: captureResponseText,
      });
    }

    let capturePayload: StripePaymentIntentResponse;
    try {
      capturePayload = JSON.parse(captureResponseText) as StripePaymentIntentResponse;
    } catch {
      return json(502, { error: 'Invalid Stripe capture response payload' });
    }

    const captureResult = {
      paymentIntentId: capturePayload.id ?? paymentIntentId,
      status: capturePayload.status ?? null,
      amountCapturedCents:
        typeof capturePayload.amount_received === 'number'
          ? Math.round(capturePayload.amount_received)
          : null,
      currency: capturePayload.currency?.toUpperCase() ?? null,
    };

    if (capturePayload.status === 'succeeded' && orderId) {
      try {
        const fullOrder = await getOrderWithFinancials(orderId);
        if (fullOrder?.id && fullOrder.carId && fullOrder.providerEarningsAmountCents) {
          const car = await getCarById(fullOrder.carId);
          if (car?.userId) {
            await accumulatePendingPayout(car.userId, fullOrder.providerEarningsAmountCents);
          }
        }
      } catch {
        // Accumulation failure should not block capture response
      }
    }

    return json(200, captureResult);
  }

  if (action === 'capturePenalty') {
    const paymentIntentId = parsedBody.paymentIntentId?.trim();
    if (!paymentIntentId) {
      return json(400, { error: 'paymentIntentId is required for capturePenalty' });
    }

    let linkedOrder:
      | {
          id: string;
          status: string;
          paymentStatus?: string | null;
          amountAuthorizedCents?: number | null;
          fareTotal?: number | null;
        }
      | null = null;

    try {
      const existingIntent = await fetchStripePaymentIntent(paymentIntentId);
      const linkedOrderId = parsedBody.orderId?.trim() || existingIntent.metadata?.orderId?.trim();

      if (!linkedOrderId) {
        return json(400, { error: 'orderId is required to capture cancellation penalty' });
      }

      linkedOrder = await getOrderById(linkedOrderId);
      if (!linkedOrder) {
        return json(404, { error: 'Linked order not found' });
      }

      if (linkedOrder.status !== 'IN_PROGRESS' && linkedOrder.status !== 'CANCELLED') {
        return json(409, {
          error: 'Cancellation penalty can only be charged after the trip has started',
          orderStatus: linkedOrder.status,
          paymentStatus: linkedOrder.paymentStatus ?? null,
        });
      }

      if (existingIntent.status === 'succeeded') {
        return json(200, {
          paymentIntentId,
          status: existingIntent.status,
          amountCapturedCents:
            typeof existingIntent.amount_received === 'number'
              ? Math.round(existingIntent.amount_received)
              : null,
          currency: existingIntent.currency?.toUpperCase() ?? null,
        });
      }
    } catch {
      // Continue with Stripe capture attempt so we can still enforce the fee when possible.
    }

    if (!linkedOrder) {
      return json(502, { error: 'Unable to resolve linked order for cancellation penalty' });
    }

    const penaltyBaseCents =
      normalizeAmountCents(linkedOrder.amountAuthorizedCents ?? undefined) ??
      normalizeAmountCents(
        typeof linkedOrder.fareTotal === 'number'
          ? Math.round(linkedOrder.fareTotal * 100)
          : undefined,
      ) ??
      0;

    const captureAmountCents = Math.max(1, Math.round((penaltyBaseCents * CANCEL_PENALTY_BPS) / 10000));
    const captureParams = new URLSearchParams();
    captureParams.set('amount_to_capture', String(captureAmountCents));

    const captureResponse = await fetch(
      `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `capture_penalty:${paymentIntentId}`,
        },
        body: captureParams,
      },
    );

    const captureResponseText = await captureResponse.text();
    if (!captureResponse.ok) {
      return json(captureResponse.status, {
        error: 'Stripe cancellation penalty capture failed',
        details: captureResponseText,
      });
    }

    let capturePayload: StripePaymentIntentResponse;
    try {
      capturePayload = JSON.parse(captureResponseText) as StripePaymentIntentResponse;
    } catch {
      return json(502, { error: 'Invalid Stripe penalty capture response payload' });
    }

    return json(200, {
      paymentIntentId: capturePayload.id ?? paymentIntentId,
      status: capturePayload.status ?? null,
      amountCapturedCents:
        typeof capturePayload.amount_received === 'number'
          ? Math.round(capturePayload.amount_received)
          : captureAmountCents,
      currency: capturePayload.currency?.toUpperCase() ?? null,
    });
  }

  if (action === 'cancel') {
    const paymentIntentId = parsedBody.paymentIntentId?.trim();
    if (!paymentIntentId) {
      return json(400, { error: 'paymentIntentId is required for cancel' });
    }

    try {
      const existingIntent = await fetchStripePaymentIntent(paymentIntentId);
      const linkedOrderId = parsedBody.orderId?.trim() || existingIntent.metadata?.orderId?.trim();

      if (!linkedOrderId) {
        return json(400, { error: 'orderId is required to cancel payment' });
      }

      const linkedOrder = await getOrderById(linkedOrderId);
      if (!linkedOrder) {
        return json(404, { error: 'Linked order not found' });
      }

      if (linkedOrder.status === 'COMPLETED' || linkedOrder.paymentStatus === 'CAPTURED') {
        return json(409, {
          error: 'Payment can only be canceled before capture',
          orderStatus: linkedOrder.status,
          paymentStatus: linkedOrder.paymentStatus ?? null,
        });
      }

      if (existingIntent.status === 'canceled') {
        return json(200, {
          paymentIntentId,
          status: existingIntent.status,
          currency: existingIntent.currency?.toUpperCase() ?? null,
        });
      }

      if (existingIntent.status === 'succeeded') {
        return json(409, {
          error: 'Payment intent already captured and cannot be canceled',
          status: existingIntent.status,
        });
      }
    } catch {
      // If Stripe or AppSync lookup fails, let the cancel request try and report its own error.
    }

    const cancelResponse = await fetch('https://api.stripe.com/v1/payment_intents/' + encodeURIComponent(paymentIntentId) + '/cancel', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': `cancel:${paymentIntentId}`,
      },
    });

    const cancelResponseText = await cancelResponse.text();
    if (!cancelResponse.ok) {
      return json(cancelResponse.status, {
        error: 'Stripe payment intent cancel failed',
        details: cancelResponseText,
      });
    }

    let cancelPayload: StripePaymentIntentResponse;
    try {
      cancelPayload = JSON.parse(cancelResponseText) as StripePaymentIntentResponse;
    } catch {
      return json(502, { error: 'Invalid Stripe cancel response payload' });
    }

    return json(200, {
      paymentIntentId: cancelPayload.id ?? paymentIntentId,
      status: cancelPayload.status ?? null,
      currency: cancelPayload.currency?.toUpperCase() ?? null,
    });
  }

  if (action === 'setup') {
    let customerId = await resolveCustomerId();
    if (!customerId) {
      return json(400, { error: 'customerId is required for setup' });
    }

    console.log(`[setup] Starting with customerId: ${customerId}`);

    try {
      const [setupIntent, customerEphemeralKeySecret] = await Promise.all([
        createStripeSetupIntent({
          customerId,
          orderId: setupOrderId,
          tripId: parsedBody.tripId?.trim(),
          customerEmail: customerEmail || undefined,
          customerName: customerName || undefined,
        }),
        createStripeEphemeralKey(customerId),
      ]);

      if (!setupIntent.id || !setupIntent.client_secret) {
        return json(502, { error: 'Stripe setup intent missing id or client_secret' });
      }

      console.log(`[setup] Success with customerId: ${customerId}, setupIntentId: ${setupIntent.id}`);

      return json(200, {
        setupIntentId: setupIntent.id,
        setupIntentClientSecret: setupIntent.client_secret,
        status: setupIntent.status ?? null,
        customerId,
        customerEphemeralKeySecret,
        stripeAccountHint: extractStripeAccountPrefix(STRIPE_SECRET_KEY),
      });
    } catch (error) {
      console.log(`[setup] Error: ${error instanceof Error ? error.message : String(error)}`);
      
      if (isResourceMissingError(error)) {
        try {
          console.log(`[setup] Customer not found, recreating...`);
          
          customerId = await createStripeCustomer({
            email: customerEmail || undefined,
            name: customerName || undefined,
            metadata: { userId: claims.sub },
          });

          console.log(`[setup] New customer created: ${customerId}`);

          const [setupIntent, customerEphemeralKeySecret] = await Promise.all([
            createStripeSetupIntent({
              customerId,
              orderId: setupOrderId,
              tripId: parsedBody.tripId?.trim(),
              customerEmail: customerEmail || undefined,
              customerName: customerName || undefined,
            }),
            createStripeEphemeralKey(customerId),
          ]);

          if (!setupIntent.id || !setupIntent.client_secret) {
            return json(502, { error: 'Stripe setup intent missing id or client_secret' });
          }

          console.log(`[setup] Success with new customerId: ${customerId}, setupIntentId: ${setupIntent.id}`);

          return json(200, {
            setupIntentId: setupIntent.id,
            setupIntentClientSecret: setupIntent.client_secret,
            status: setupIntent.status ?? null,
            customerId,
            customerEphemeralKeySecret,
            stripeAccountHint: extractStripeAccountPrefix(STRIPE_SECRET_KEY),
            customerRecreated: true,
          });
        } catch (recreateError) {
          const recreateMsg = recreateError instanceof Error ? recreateError.message : String(recreateError);
          console.error(`[setup] Recreate failed: ${recreateMsg.slice(0, 500)}`);
          return json(502, {
            error: 'Stripe setup failed after customer recreation',
            details: recreateMsg.slice(0, 500),
          });
        }
      }
      const setupErrorMessage = error instanceof Error ? error.message : String(error);
      console.error(`[setup] Unhandled error, returning 502: ${setupErrorMessage.slice(0, 500)}`);
      return json(502, {
        error: 'Stripe setup failed',
        details: setupErrorMessage.slice(0, 500),
      });
    }
  }

  if (action === 'listPaymentMethods') {
    const customerId = providedCustomerId;
    if (!customerId) {
      return json(200, {
        customerId: null,
        methods: [],
        count: 0,
        customerExists: false,
      });
    }

    try {
      const result = await listStripePaymentMethods(customerId);
      return json(200, {
        customerId,
        methods: result.methods,
        count: result.methods.length,
        customerExists: result.customerExists,
      });
    } catch (error) {
      const errMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error(`[listPaymentMethods] Failed for customer ${customerId}: ${errMessage.substring(0, 500)}`);
      return json(200, {
        customerId,
        methods: [],
        count: 0,
        customerExists: false,
      });
    }
  }

  if (action === 'createConnectAccount') {
    const providerId = parsedBody.providerId?.trim();
    if (!providerId) {
      return json(400, { error: 'providerId is required for createConnectAccount' });
    }

    const provider = await getProviderById(providerId);
    if (!provider?.id) {
      return json(404, { error: 'Provider not found' });
    }

    if (provider.stripeAccountId) {
      const existingAccount = await fetchStripeConnectAccount(provider.stripeAccountId);
      const externalAccount = existingAccount.external_accounts?.data?.[0];

      return json(200, {
        accountId: provider.stripeAccountId,
        accountStatus: existingAccount.details_submitted ? 'ACTIVE' : 'PENDING_VERIFICATION',
        chargesEnabled: existingAccount.charges_enabled ?? false,
        payoutsEnabled: existingAccount.payouts_enabled ?? false,
        detailsSubmitted: existingAccount.details_submitted ?? false,
        externalAccountLast4: externalAccount?.last4 ?? null,
      });
    }

    const accountEmail = parsedBody.email?.trim() ?? claims.email ?? '';
    if (!accountEmail) {
      return json(400, { error: 'email is required for Stripe Connect onboarding' });
    }

    const accountCountry = parsedBody.country?.trim() ?? 'MX';

    try {
      const account = await createStripeConnectAccount({
        email: accountEmail,
        country: accountCountry,
        metadata: { providerId, userId: provider.userId ?? claims.sub },
      });

      if (!account.id) {
        return json(502, { error: 'Stripe Connect account creation failed' });
      }

      const accountLink = await createStripeAccountLink({
        accountId: account.id,
        refreshUrl: 'godeluxe://stripe-onboarding/refresh',
        returnUrl: 'godeluxe://stripe-onboarding/return',
      });

      if (!accountLink.url) {
        return json(502, { error: 'Stripe account link creation failed' });
      }

      await updateProviderStripeFields(providerId, {
        stripeAccountId: account.id,
        stripeAccountStatus: 'PENDING_VERIFICATION',
        stripeChargesEnabled: false,
        stripePayoutsEnabled: false,
        stripeDetailsSubmitted: false,
      });

      return json(200, {
        accountId: account.id,
        accountLink: accountLink.url,
        accountStatus: 'PENDING_VERIFICATION',
        chargesEnabled: false,
        payoutsEnabled: false,
        detailsSubmitted: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error creating Connect account';
      return json(502, { error: 'Stripe Connect account creation failed', details: message });
    }
  }

  if (action === 'createTransfer') {
    const orderId = parsedBody.orderId?.trim();
    if (!orderId) {
      return json(400, { error: 'orderId is required for createTransfer' });
    }

    const order = await getOrderWithFinancials(orderId);
    if (!order?.id) {
      return json(404, { error: 'Order not found' });
    }

    if (order.status !== 'COMPLETED') {
      return json(409, {
        error: 'Transfer can only be created after trip completion',
        orderStatus: order.status,
      });
    }

    if (order.paymentStatus !== 'CAPTURED') {
      return json(409, {
        error: 'Transfer can only be created after payment is captured',
        paymentStatus: order.paymentStatus,
      });
    }

    if (order.transferId) {
      return json(200, {
        transferId: order.transferId,
        status: 'ALREADY_EXISTS',
        message: 'Transfer already created for this order',
      });
    }

    if (!order.carId) {
      return json(400, { error: 'Order has no associated car/driver' });
    }

    const car = await getCarById(order.carId);
    if (!car?.userId) {
      return json(404, { error: 'Driver not found for this order' });
    }

    const provider = await getProviderByUserId(car.userId);
    if (!provider?.id) {
      return json(404, { error: 'Provider record not found for driver' });
    }

    if (!provider.stripeAccountId) {
      return json(400, { error: 'Driver has no Stripe Connect account', code: 'STRIPE_ACCOUNT_NOT_FOUND' });
    }

    if (!provider.stripeChargesEnabled) {
      return json(400, { error: 'Driver Stripe account cannot receive transfers', code: 'STRIPE_CHARGES_DISABLED' });
    }

    const transferAmountCents = order.providerEarningsAmountCents;
    if (!transferAmountCents || transferAmountCents <= 0) {
      return json(400, { error: 'No provider earnings amount set on order' });
    }

    const currency = order.currency?.toLowerCase() ?? 'mxn';

    try {
      const transfer = await createStripeTransfer({
        amountCents: transferAmountCents,
        currency,
        destinationAccountId: provider.stripeAccountId,
        metadata: {
          orderId: order.id,
          providerId: provider.id,
          platformFeeCents: String(order.platformFeeAmountCents ?? 0),
        },
      });

      if (!transfer.id) {
        return json(502, { error: 'Stripe transfer creation failed' });
      }

      await updateOrderTransferId(orderId, transfer.id);

      await createPayoutRecord({
        providerUserId: car.userId,
        orderId: order.id,
        transferId: transfer.id,
        destinationAccountId: provider.stripeAccountId,
        amountCents: transferAmountCents,
        currency: currency.toUpperCase(),
        status: 'PENDING',
      });

      await createPaymentTransactionForTransfer({
        orderId: order.id,
        transferId: transfer.id,
        amountCents: transferAmountCents,
        currency,
        destinationAccountId: provider.stripeAccountId,
      });

      return json(200, {
        transferId: transfer.id,
        amount: transfer.amount ?? transferAmountCents,
        currency: transfer.currency?.toUpperCase() ?? currency.toUpperCase(),
        destination: transfer.destination ?? provider.stripeAccountId,
        status: 'CREATED',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error creating transfer';
      return json(502, { error: 'Stripe transfer creation failed', details: message });
    }
  }

  if (action === 'getDriverBalance') {
    const providerId = parsedBody.providerId?.trim();
    let provider: ProviderByUserResult = null;

    if (providerId) {
      const p = await getProviderById(providerId);
      provider = p ? {
        id: p.id ?? '',
        stripeAccountId: p.stripeAccountId ?? null,
        stripeAccountStatus: p.stripeAccountStatus ?? null,
        stripeChargesEnabled: p.stripeChargesEnabled ?? null,
        stripePayoutsEnabled: p.stripePayoutsEnabled ?? null,
        userId: p.userId ?? null,
        pendingPayoutCents: p.pendingPayoutCents ?? null,
      } : null;
    } else {
      provider = await getProviderByUserId(claims.sub);
    }

    const stripeAccountId = provider?.stripeAccountId ?? null;
    const pendingPayoutCents = provider?.pendingPayoutCents ?? null;

    if (!stripeAccountId && !pendingPayoutCents) {
      return json(400, { error: 'Driver has no Stripe Connect account', code: 'STRIPE_ACCOUNT_NOT_FOUND' });
    }

    try {
      const result: Record<string, unknown> = {
        accumulated: {
          amount: pendingPayoutCents ?? 0,
          currency: 'MXN',
          nextPayoutDate: getNextMonday(),
        },
      };

      if (stripeAccountId) {
        const balance = await fetchStripeBalance(stripeAccountId);
        result.available = (balance.available ?? []).map((item) => ({
          amount: item.amount ?? 0,
          currency: item.currency?.toUpperCase() ?? 'MXN',
          sourceTypes: {
            cardPayments: item.source_types?.card_payments ?? 0,
          },
        }));
        result.pending = (balance.pending ?? []).map((item) => ({
          amount: item.amount ?? 0,
          currency: item.currency?.toUpperCase() ?? 'MXN',
          arrivalBlockDate:
            typeof item.arrival_block_date === 'number'
              ? new Date(item.arrival_block_date * 1000).toISOString()
              : null,
        }));
      }

      return json(200, result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error fetching balance';
      return json(502, { error: 'Failed to fetch driver balance', details: message });
    }
  }

  if (action === 'listDriverPayouts') {
    const providerId = parsedBody.providerId?.trim();
    let stripeAccountId: string | null = null;

    if (providerId) {
      const provider = await getProviderById(providerId);
      stripeAccountId = provider?.stripeAccountId ?? null;
    } else {
      const provider = await getProviderByUserId(claims.sub);
      stripeAccountId = provider?.stripeAccountId ?? null;
    }

    if (!stripeAccountId) {
      return json(400, { error: 'Driver has no Stripe Connect account', code: 'STRIPE_ACCOUNT_NOT_FOUND' });
    }

    try {
      const payouts = await fetchStripePayouts({
        stripeAccountId,
        limit: parsedBody.limit,
        startingAfter: parsedBody.startingAfter?.trim(),
      });

      return json(200, {
        payouts: (payouts.data ?? []).map((item) => ({
          id: item.id ?? '',
          amount: item.amount ?? 0,
          currency: item.currency?.toUpperCase() ?? 'MXN',
          status: item.status ?? 'UNKNOWN',
          arrivalDate:
            typeof item.arrival_date === 'number'
              ? new Date(item.arrival_date * 1000).toISOString()
              : null,
          createdAt:
            typeof item.created === 'number'
              ? new Date(item.created * 1000).toISOString()
              : null,
          failureCode: item.failure_code ?? null,
          failureMessage: item.failure_message ?? null,
        })),
        hasMore: payouts.has_more ?? false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error fetching payouts';
      return json(502, { error: 'Failed to fetch driver payouts', details: message });
    }
  }

  const orderId = setupOrderId;
  if (!orderId) {
    return json(400, { error: 'orderId is required' });
  }

  const amountCents = normalizeAmountCents(parsedBody.amountCents);
  if (!amountCents) {
    return json(400, { error: 'amountCents must be a positive integer' });
  }

  // ─── Validación server-side del precio (no confiar en el cliente) ─────────
  const order = await getOrderById(orderId);
  if (!order) {
    return json(404, { error: 'Linked order not found' });
  }

  if (order.userId !== claims.sub) {
    return json(403, { error: 'Order does not belong to authenticated user' });
  }

  if (amountCents < MIN_FARE_CENTS) {
    return json(400, { error: `Monto menor a la tarifa minima (${MIN_FARE_MXN} MXN)` });
  }

  if (
    typeof order.fareTotal === 'number' &&
    Number.isFinite(order.fareTotal) &&
    amountCents !== Math.round(order.fareTotal * 100)
  ) {
    return json(409, {
      error: 'Monto no coincide con la tarifa de la orden',
      expectedCents: Math.round(order.fareTotal * 100),
    });
  }

  try {
    if (!order.scheduledFor) {
      const serverQuote = await fetchServerQuoteMxn(order);
      if (serverQuote != null) {
        const amountMxn = amountCents / 100;
        const lowerBound = Math.floor(serverQuote * QUOTE_TOLERANCE_LOWER) - 1;
        const upperBound = Math.ceil(serverQuote * QUOTE_TOLERANCE_UPPER) + 1;
        if (amountMxn < lowerBound || amountMxn > upperBound) {
          return json(409, {
            error: 'Monto fuera del rango autorizado para esta tarifa',
            expected: serverQuote,
          });
        }
      } else {
        console.warn('[create] Quote validation skipped: distancia no disponible');
      }
    }
  } catch (error) {
    console.error('[create] Quote validation skipped', error);
  }

  const customerId = await resolveCustomerId();

  console.log(`[create] orderId=${orderId} customerId=${customerId ?? 'null'} paymentMethodId=${parsedBody.paymentMethodId?.trim() ?? 'null'} idempotencyKey=payment:${orderId}`);

  const stripeResponse = await fetch('https://api.stripe.com/v1/payment_intents', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': `payment:${orderId}`,
    },
    body: buildStripePayload({
      orderId,
      tripId: parsedBody.tripId?.trim(),
      amountCents,
      currency: parsedBody.currency,
      customerId: customerId ?? undefined,
      paymentMethodId: parsedBody.paymentMethodId?.trim(),
    }),
  });

  const responseText = await stripeResponse.text();

  if (!stripeResponse.ok) {
    let errorCode: string | undefined;
    let errorMessage: string | undefined;
    let declineCode: string | undefined;
    let errorType: string | undefined;
    try {
      const parsed = JSON.parse(responseText) as {
        error?: { code?: string; message?: string; type?: string; decline_code?: string };
      };
      errorCode = parsed?.error?.code;
      errorMessage = parsed?.error?.message;
      declineCode = parsed?.error?.decline_code;
      errorType = parsed?.error?.type;
      console.log(`[create] Stripe error: code=${errorCode ?? 'unknown'} decline=${declineCode ?? 'none'} type=${errorType ?? 'unknown'} message=${(errorMessage ?? '').slice(0, 200)}`);
    } catch {
      console.log(`[create] Stripe error (raw): ${responseText.slice(0, 200)}`);
    }

    if (errorCode === 'resource_missing') {
      return json(409, {
        error: 'Payment method or customer no longer exists',
        code: 'STRIPE_RESOURCE_MISSING',
        stripeAccountHint: extractStripeAccountPrefix(STRIPE_SECRET_KEY),
      });
    }

    // Tarjetas con CVV dinámico / 3DS: el cobro off-session con PM guardado
    // falla sin el CVV vigente. Propagar código para mensaje específico.
    const normalizedDecline = declineCode?.trim() ?? '';
    const normalizedCode = errorCode?.trim() ?? '';
    if (normalizedCode === 'authentication_required' || normalizedDecline === 'authentication_required') {
      return json(409, {
        error: 'La tarjeta requiere autenticación (3DS o CVV dinámico vigente)',
        code: 'STRIPE_AUTHENTICATION_REQUIRED',
        details: responseText.slice(0, 500),
      });
    }
    if (normalizedCode === 'incorrect_cvc' || normalizedDecline === 'incorrect_cvc') {
      return json(409, {
        error: 'CVV incorrecto o dinámico vencido. Usa el CVV actual de tu app bancaria',
        code: 'STRIPE_INCORRECT_CVC',
        details: responseText.slice(0, 500),
      });
    }
    if (normalizedCode === 'expired_card') {
      return json(409, {
        error: 'Tarjeta vencida',
        code: 'STRIPE_CARD_EXPIRED',
        details: responseText.slice(0, 500),
      });
    }
    if (normalizedCode === 'insufficient_funds' || normalizedDecline === 'insufficient_funds') {
      return json(409, {
        error: 'Fondos insuficientes',
        code: 'STRIPE_INSUFFICIENT_FUNDS',
        details: responseText.slice(0, 500),
      });
    }
    if (errorType === 'card_error') {
      return json(stripeResponse.status, {
        error: errorMessage || 'Tarjeta rechazada por el banco',
        code: 'STRIPE_CARD_DECLINED',
        declineCode: normalizedDecline || undefined,
        details: responseText.slice(0, 500),
      });
    }

    return json(stripeResponse.status, {
      error: 'Stripe payment intent creation failed',
      details: responseText,
    });
  }

  let stripePayload: StripePaymentIntentResponse;
  try {
    stripePayload = JSON.parse(responseText) as StripePaymentIntentResponse;
  } catch {
    return json(502, { error: 'Invalid Stripe response payload' });
  }

  if (!stripePayload.id || !stripePayload.client_secret) {
    return json(502, { error: 'Stripe response missing id or client_secret' });
  }

  console.log(`[create] Success: paymentIntentId=${stripePayload.id} status=${stripePayload.status}`);

  return json(200, {
    paymentIntentId: stripePayload.id,
    clientSecret: stripePayload.client_secret,
    status: stripePayload.status ?? null,
    customerId: customerId ?? null,
    customerEphemeralKeySecret: customerId ? await createStripeEphemeralKey(customerId) : null,
    stripeAccountHint: extractStripeAccountPrefix(STRIPE_SECRET_KEY),
  });
};
