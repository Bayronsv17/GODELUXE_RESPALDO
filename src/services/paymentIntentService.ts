import { CREATE_PAYMENT_INTENT_URL } from '@env';
import { getAuthBearerToken } from './authService';

// AsyncStorage es opcional en tests / Node; usa lazy require para evitar Jest SyntaxError
let AsyncStorage: {
  getItem: (k: string) => Promise<string | null>;
  setItem: (k: string, v: string) => Promise<void>;
  removeItem: (k: string) => Promise<void>;
} | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
  const mod = require('@react-native-async-storage/async-storage');
  AsyncStorage = mod.default ?? mod;
} catch {
  AsyncStorage = {
    getItem: async () => null,
    setItem: async () => {},
    removeItem: async () => {},
  };
}

export interface CreatePaymentIntentPayload {
  orderId: string;
  tripId?: string;
  amountCents: number;
  currency: string;
  customerId?: string;
  customerEmail?: string;
  customerName?: string;
  paymentMethodId?: string;
}

export interface PaymentIntentResult {
  clientSecret: string;
  paymentIntentId: string;
  status?: string | null;
  customerId?: string | null;
  customerEphemeralKeySecret?: string | null;
  stripeAccountHint?: string | null;
}

export interface CapturePaymentIntentPayload {
  orderId?: string;
  paymentIntentId: string;
  amountToCaptureCents?: number;
  tipCents?: number;
}

export interface CapturePaymentIntentResult {
  paymentIntentId: string;
  status?: string | null;
  amountCapturedCents?: number | null;
  currency?: string | null;
}

export interface CaptureCancellationPenaltyPaymentIntentPayload {
  orderId?: string;
  paymentIntentId: string;
}

export interface CaptureCancellationPenaltyPaymentIntentResult {
  paymentIntentId: string;
  status?: string | null;
  amountCapturedCents?: number | null;
  currency?: string | null;
}

export interface CancelPaymentIntentPayload {
  orderId?: string;
  paymentIntentId: string;
}

export interface CancelPaymentIntentResult {
  paymentIntentId: string;
  status?: string | null;
  currency?: string | null;
}

export interface ExpireSearchPaymentResult {
  orderId: string;
  outcome: 'released' | 'no_payment' | 'assigned' | 'not_due' | 'not_eligible';
  orderStatus?: string;
  retryAfterMs?: number;
}

export interface SetupPaymentMethodPayload {
  userId: string;
  customerId?: string;
  customerEmail?: string;
  customerName?: string;
  orderId?: string;
  tripId?: string;
}

export interface SetupPaymentMethodResult {
  setupIntentId: string;
  setupIntentClientSecret: string;
  customerId: string;
  customerEphemeralKeySecret: string;
  status?: string | null;
  stripeAccountHint?: string | null;
}

export interface StripePaymentMethodSummary {
  id: string;
  brand: string;
  last4: string;
  expMonth: number | null;
  expYear: number | null;
  isDefault: boolean;
  funding?: string | null;
  country?: string | null;
  billingName?: string | null;
}

export interface ListPaymentMethodsPayload {
  customerId?: string | null;
}

export interface ListPaymentMethodsResult {
  customerId: string | null;
  methods: StripePaymentMethodSummary[];
  count: number;
  customerExists: boolean;
}

export class PaymentServiceError extends Error {
  public readonly code: string | null;

  constructor(message: string, code?: string | null) {
    super(message);
    this.name = 'PaymentServiceError';
    this.code = code ?? null;
  }
}

const resolveTimeoutMs = (action: string): number => {
  switch (action) {
    case 'capture':
    case 'capturePenalty':
      return 25_000;
    case 'create':
    case 'setup':
      return 22_000;
    case 'listPaymentMethods':
      return 12_000;
    case 'cancel':
    default:
      return 12_000;
  }
};

// ─── Cache para listStripePaymentMethods (instant open) ─────────────────────
const METHODS_CACHE_TTL_MS = 60_000;
const METHODS_CACHE_KEY_PREFIX = 'godeluxe.stripe.methods.cache.v1:';
let methodsMemoryCache = new Map<string, { result: ListPaymentMethodsResult; ts: number }>();
const methodsInFlight = new Map<string, Promise<ListPaymentMethodsResult>>();
const IS_TEST_ENV = typeof process !== 'undefined' && (process.env as { NODE_ENV?: string })?.NODE_ENV === 'test';

const buildMethodsCacheKey = (customerId: string): string => `${METHODS_CACHE_KEY_PREFIX}${customerId.trim()}`;

const readMethodsMemoryCache = (customerId: string): ListPaymentMethodsResult | null => {
  const normalized = customerId.trim();
  const hit = methodsMemoryCache.get(normalized);
  if (!hit) return null;
  if (Date.now() - hit.ts > METHODS_CACHE_TTL_MS) {
    methodsMemoryCache.delete(normalized);
    return null;
  }
  return hit.result;
};

const writeMethodsMemoryCache = (customerId: string, result: ListPaymentMethodsResult): void => {
  methodsMemoryCache.set(customerId.trim(), { result, ts: Date.now() });
};

export const invalidateStripeMethodsCache = (customerId?: string): void => {
  if (customerId?.trim()) {
    methodsMemoryCache.delete(customerId.trim());
    AsyncStorage?.removeItem(buildMethodsCacheKey(customerId.trim())).catch(() => undefined);
  } else {
    methodsMemoryCache.clear();
  }
  // también limpia inFlight para permitir reintento inmediato
  if (customerId?.trim()) methodsInFlight.delete(customerId.trim());
  else methodsInFlight.clear();
};

// ─── Cache para SetupIntent (prefetch para open instantáneo) ─────────────────
const SETUP_CACHE_TTL_MS = 5 * 60_000;
const setupMemoryCache = new Map<string, { result: SetupPaymentMethodResult; ts: number }>();
const setupInFlight = new Map<string, Promise<SetupPaymentMethodResult>>();

const buildSetupCacheKey = (userId: string, customerId?: string | null): string =>
  `${userId.trim()}:${customerId?.trim() ?? ''}`;

export const getCachedSetupIntent = (userId: string, customerId?: string | null): SetupPaymentMethodResult | null => {
  if (IS_TEST_ENV) return null;
  const key = buildSetupCacheKey(userId, customerId);
  const hit = setupMemoryCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > SETUP_CACHE_TTL_MS) {
    setupMemoryCache.delete(key);
    return null;
  }
  return hit.result;
};

export const setCachedSetupIntent = (userId: string, customerId: string | null | undefined, result: SetupPaymentMethodResult): void => {
  if (IS_TEST_ENV) return;
  const key = buildSetupCacheKey(userId, customerId);
  setupMemoryCache.set(key, { result, ts: Date.now() });
};

export const invalidateSetupIntentCache = (userId?: string, customerId?: string | null): void => {
  if (userId?.trim() && customerId !== undefined) {
    setupMemoryCache.delete(buildSetupCacheKey(userId, customerId));
    setupInFlight.delete(buildSetupCacheKey(userId, customerId));
  } else if (userId?.trim()) {
    for (const k of Array.from(setupMemoryCache.keys())) {
      if (k.startsWith(`${userId.trim()}:`)) setupMemoryCache.delete(k);
    }
    for (const k of Array.from(setupInFlight.keys())) {
      if (k.startsWith(`${userId.trim()}:`)) setupInFlight.delete(k);
    }
  } else {
    setupMemoryCache.clear();
    setupInFlight.clear();
  }
};

export const prefetchSetupPaymentMethod = (payload: SetupPaymentMethodPayload): void => {
  if (IS_TEST_ENV) return;
  const key = buildSetupCacheKey(payload.userId, payload.customerId);
  if (setupMemoryCache.has(key) && getCachedSetupIntent(payload.userId, payload.customerId)) return;
  if (setupInFlight.has(key)) return;
  const p = createSetupPaymentMethod(payload).then((res) => {
    setCachedSetupIntent(payload.userId, payload.customerId, res);
    return res;
  }).catch(() => {
    // no cachear errores, solo deja que el tap haga fetch real
    setupInFlight.delete(key);
    throw new Error('prefetch failed');
  });
  setupInFlight.set(key, p);
  void p.catch(() => undefined);
};

const readMethodsPersistentCache = async (customerId: string): Promise<ListPaymentMethodsResult | null> => {
  if (!AsyncStorage) return null;
  try {
    const raw = await AsyncStorage.getItem(buildMethodsCacheKey(customerId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { result: ListPaymentMethodsResult; ts: number };
    if (Date.now() - parsed.ts > METHODS_CACHE_TTL_MS) return null;
    // hidrata memoria para siguientes accesos sincrónicos
    methodsMemoryCache.set(customerId.trim(), { result: parsed.result, ts: parsed.ts });
    return parsed.result;
  } catch {
    return null;
  }
};

const writeMethodsPersistentCache = async (customerId: string, result: ListPaymentMethodsResult): Promise<void> => {
  if (!AsyncStorage) return;
  try {
    await AsyncStorage.setItem(
      buildMethodsCacheKey(customerId),
      JSON.stringify({ result, ts: Date.now() }),
    );
  } catch {}
};

const resolveEndpoint = (): string => {
  const url = CREATE_PAYMENT_INTENT_URL?.trim().replace(/\/+$/, '');
  if (!url) {
    throw new Error('paymentIntentService: CREATE_PAYMENT_INTENT_URL no está configurado');
  }
  return url;
};

const isPaymentIntentResult = (value: unknown): value is PaymentIntentResult => {
  if (typeof value !== 'object' || value === null) return false;

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.clientSecret === 'string' &&
    candidate.clientSecret.trim().length > 0 &&
    typeof candidate.paymentIntentId === 'string' &&
    candidate.paymentIntentId.trim().length > 0
  );
};

const isCapturePaymentIntentResult = (value: unknown): value is CapturePaymentIntentResult => {
  if (typeof value !== 'object' || value === null) return false;

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.paymentIntentId === 'string' &&
    candidate.paymentIntentId.trim().length > 0
  );
};

const isCaptureCancellationPenaltyPaymentIntentResult = (
  value: unknown,
): value is CaptureCancellationPenaltyPaymentIntentResult => {
  if (typeof value !== 'object' || value === null) return false;

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.paymentIntentId === 'string' &&
    candidate.paymentIntentId.trim().length > 0
  );
};

const isCancelPaymentIntentResult = (value: unknown): value is CancelPaymentIntentResult => {
  if (typeof value !== 'object' || value === null) return false;

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.paymentIntentId === 'string' &&
    candidate.paymentIntentId.trim().length > 0
  );
};

export interface SendPaymentIntentRequestOptions {
  signal?: AbortSignal;
}

const sleepMs = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const sendPaymentIntentRequest = async (
  body: Record<string, unknown>,
  opts?: SendPaymentIntentRequestOptions,
  retryAttempt = 0,
): Promise<unknown> => {
  const action = typeof body?.action === 'string' ? body.action : '';
  const timeoutMs = resolveTimeoutMs(action);

  const bearerToken = await getAuthBearerToken(retryAttempt > 0 ? { forceRefresh: true } : undefined);
  if (!bearerToken) {
    // Reintento una vez si fue timeout de token (caso 3G/emulador con WiFi host rápido)
    if (retryAttempt < 1) {
      await sleepMs(600);
      return sendPaymentIntentRequest(body, opts, retryAttempt + 1);
    }
    throw new Error('createPaymentIntent: sesión no disponible');
  }

  const url = resolveEndpoint();
  const payload = JSON.stringify(body);

  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);

  // Combinar timeout + señal externa del caller (modal close)
  const externalSignal = opts?.signal;
  const combinedSignal: AbortSignal | undefined = externalSignal
    ? (() => {
        if (externalSignal.aborted) {
          timeoutController.abort();
        } else {
          externalSignal.addEventListener('abort', () => timeoutController.abort(), { once: true });
        }
        return timeoutController.signal;
      })()
    : timeoutController.signal;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
      },
      body: payload,
      signal: combinedSignal,
    });

    const rawBody = await response.text();

    if (!response.ok) {
      let errorMessage = `paymentIntentService: HTTP ${response.status}`;
      let errorCode: string | null = null;

      if (rawBody) {
        try {
          const parsedError = JSON.parse(rawBody) as Record<string, unknown>;
          // Soporta múltiples formatos: {error}, {Message}, {message}, {details}
          const candidates: unknown[] = [
            parsedError.error,
            (parsedError as Record<string, unknown>).Message,
            parsedError.message,
            parsedError.details,
            (parsedError as unknown as { error?: { message?: unknown } })?.error?.message,
          ];
          let foundMessage: string | null = null;
          for (const cand of candidates) {
            if (typeof cand === 'string' && cand.trim()) {
              foundMessage = cand.trim();
              break;
            }
          }
          if (foundMessage) {
            errorMessage = foundMessage;
          } else if (response.status === 403 && rawBody.includes('Message')) {
            // Caso típico cuando la Lambda URL está desactualizada/eliminada -> {"Message":null} con 403
            errorMessage =
              'Acceso denegado (403): URL de pagos desactualizada o sin permisos. Verifica CREATE_PAYMENT_INTENT_URL';
          } else if (rawBody.trim() && rawBody.trim() !== '{"Message":null}' && rawBody.trim() !== '{}') {
            // Fallback: si el body no aportó mensaje legible pero no es el genérico de AWS, úsalo truncado
            const trimmed = rawBody.trim();
            if (trimmed.length < 500) {
              errorMessage = trimmed;
            }
          }

          const rawCode = parsedError.code;
          if (typeof rawCode === 'string' && rawCode.trim()) {
            errorCode = rawCode.trim();
          } else {
            const nestedCode = (parsedError as unknown as { error?: { code?: unknown } })?.error?.code;
            if (typeof nestedCode === 'string' && nestedCode.trim()) {
              errorCode = nestedCode.trim();
            }
          }
        } catch {
          // Body no es JSON válido: úsalo si tiene contenido
          if (rawBody.trim()) {
            errorMessage = rawBody.trim().slice(0, 500);
          }
        }
      }

      throw new PaymentServiceError(errorMessage, errorCode);
    }

    try {
      return JSON.parse(rawBody);
    } catch {
      throw new Error('paymentIntentService: respuesta JSON inválida');
    }
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      const isExternalAbort = Boolean(opts?.signal?.aborted);
      if (isExternalAbort) throw error;
      // Timeout real (Lambda cold-start) → reintento automático una vez
      if (retryAttempt < 1) {
        clearTimeout(timeoutId);
        if (__DEV__) console.warn(`[paymentIntentService] timeout ${action}, reintentando (${retryAttempt + 1}/1)`);
        await sleepMs(700);
        return sendPaymentIntentRequest(body, opts, retryAttempt + 1);
      }
      throw new Error('paymentIntentService: timeout de solicitud');
    }

    throw error instanceof Error ? error : new Error('paymentIntentService: error desconocido');
  } finally {
    clearTimeout(timeoutId);
  }
};

export const createPaymentIntent = async (
  payload: CreatePaymentIntentPayload,
  opts?: SendPaymentIntentRequestOptions,
): Promise<PaymentIntentResult> => {
  const parsed = await sendPaymentIntentRequest(
    {
      action: 'create',
      ...payload,
    },
    opts,
  );

  if (!isPaymentIntentResult(parsed)) {
    throw new Error('createPaymentIntent: contrato de respuesta inválido');
  }

  return parsed;
};

export const createSetupPaymentMethod = async (
  payload: SetupPaymentMethodPayload,
  opts?: SendPaymentIntentRequestOptions,
): Promise<SetupPaymentMethodResult> => {
  const parsed = await sendPaymentIntentRequest(
    {
      action: 'setup',
      ...payload,
    },
    opts,
  );

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as Record<string, unknown>).setupIntentId !== 'string' ||
    typeof (parsed as Record<string, unknown>).setupIntentClientSecret !== 'string' ||
    typeof (parsed as Record<string, unknown>).customerId !== 'string' ||
    typeof (parsed as Record<string, unknown>).customerEphemeralKeySecret !== 'string'
  ) {
    throw new Error('createSetupPaymentMethod: contrato de respuesta inválido');
  }

  return parsed as SetupPaymentMethodResult;
};

export const capturePaymentIntent = async (
  payload: CapturePaymentIntentPayload,
  opts?: SendPaymentIntentRequestOptions,
): Promise<CapturePaymentIntentResult> => {
  const parsed = await sendPaymentIntentRequest(
    {
      action: 'capture',
      orderId: payload.orderId,
      paymentIntentId: payload.paymentIntentId,
      amountToCaptureCents: payload.amountToCaptureCents,
      tipCents: payload.tipCents,
    },
    opts,
  );

  if (!isCapturePaymentIntentResult(parsed)) {
    throw new Error('capturePaymentIntent: contrato de respuesta inválido');
  }

  return parsed;
};

export const captureCancellationPenaltyPaymentIntent = async (
  payload: CaptureCancellationPenaltyPaymentIntentPayload,
  opts?: SendPaymentIntentRequestOptions,
): Promise<CaptureCancellationPenaltyPaymentIntentResult> => {
  const parsed = await sendPaymentIntentRequest(
    {
      action: 'capturePenalty',
      orderId: payload.orderId,
      paymentIntentId: payload.paymentIntentId,
    },
    opts,
  );

  if (!isCaptureCancellationPenaltyPaymentIntentResult(parsed)) {
    throw new Error('captureCancellationPenaltyPaymentIntent: contrato de respuesta inválido');
  }

  return parsed;
};

export const cancelPaymentIntent = async (
  payload: CancelPaymentIntentPayload,
  opts?: SendPaymentIntentRequestOptions,
): Promise<CancelPaymentIntentResult> => {
  const parsed = await sendPaymentIntentRequest(
    {
      action: 'cancel',
      orderId: payload.orderId,
      paymentIntentId: payload.paymentIntentId,
    },
    opts,
  );

  if (!isCancelPaymentIntentResult(parsed)) {
    throw new Error('cancelPaymentIntent: contrato de respuesta inválido');
  }

  return parsed;
};

/** The server closes only a still-unassigned search before releasing its hold. */
export const expireSearchPayment = async (payload: { orderId: string; paymentIntentId?: string }): Promise<ExpireSearchPaymentResult> => {
  const parsed = await sendPaymentIntentRequest({ action: 'expireSearch', ...payload });
  if (!parsed || typeof parsed !== 'object') throw new Error('No pudimos confirmar la liberación de tu retención.');
  const result = parsed as ExpireSearchPaymentResult;
  if (result.orderId !== payload.orderId || !['released', 'no_payment', 'assigned', 'not_due', 'not_eligible'].includes(result.outcome)
    || result.outcome === 'not_due' && (!Number.isFinite(result.retryAfterMs) || result.retryAfterMs! < 0)) {
    throw new Error('No pudimos confirmar la liberación de tu retención.');
  }
  return result;
};

export const listStripePaymentMethods = async (
  payload: ListPaymentMethodsPayload,
  opts?: SendPaymentIntentRequestOptions & { forceRefresh?: boolean; useCache?: boolean },
): Promise<ListPaymentMethodsResult> => {
  const customerId = payload.customerId?.trim();
  const useCache = opts?.useCache !== false;
  const forceRefresh = Boolean(opts?.forceRefresh);

  if (!customerId) {
    if (__DEV__) {
      console.log('[listPaymentMethods] no customerId, returning empty');
    }
    return {
      customerId: null,
      methods: [],
      count: 0,
      customerExists: false,
    };
  }

  // Fast path: memoria (instantáneo) — deshabilitado en tests para aislamiento
  if (!IS_TEST_ENV && useCache && !forceRefresh) {
    const memHit = readMethodsMemoryCache(customerId);
    if (memHit) {
      if (__DEV__) console.log(`[listPaymentMethods] memory cache hit for ${customerId}`);
      // SWR: refresca en background sin bloquear UI
      void fetchAndCacheMethods(customerId, opts?.signal).catch(() => undefined);
      return memHit;
    }
    // Intenta cache persistente (AsyncStorage) de forma síncrona-ish vía memoria ya hidratada en bootstrap.
    // Hacer lectura asíncrona rápida solo si no hay memoria: no bloquea más que unos ms.
    try {
      const persistent = await Promise.race([
        readMethodsPersistentCache(customerId),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 40)),
      ]);
      if (persistent) {
        if (__DEV__) console.log(`[listPaymentMethods] persistent cache hit for ${customerId}`);
        void fetchAndCacheMethods(customerId, opts?.signal).catch(() => undefined);
        return persistent;
      }
    } catch {}
  }

  // Deduplica: si ya hay fetch en vuelo para este customer, reúsalo (excepto tests)
  if (!IS_TEST_ENV && !forceRefresh) {
    const inflight = methodsInFlight.get(customerId);
    if (inflight) {
      if (__DEV__) console.log(`[listPaymentMethods] deduped in-flight for ${customerId}`);
      return inflight;
    }
  }

  const promise = fetchAndCacheMethods(customerId, opts?.signal);
  methodsInFlight.set(customerId, promise);
  try {
    return await promise;
  } finally {
    methodsInFlight.delete(customerId);
  }
};

const fetchAndCacheMethods = async (
  customerId: string,
  signal?: AbortSignal,
): Promise<ListPaymentMethodsResult> => {
  try {
    const parsed = await sendPaymentIntentRequest(
      {
        action: 'listPaymentMethods',
        customerId,
      },
      signal ? { signal } : undefined,
    );

    const response = parsed as Record<string, unknown>;
    const customerExists = response?.customerExists === true;

    if (!customerExists) {
      if (__DEV__) {
        console.log(`[listPaymentMethods] customer ${customerId} no longer exists, returning empty`);
      }
      return { customerId, methods: [], count: 0, customerExists: false };
    }

    if (typeof parsed !== 'object' || parsed === null || !Array.isArray(response.methods)) {
      return { customerId, methods: [], count: 0, customerExists: false };
    }

    const methods = (response.methods as Array<Record<string, unknown>>)
      .filter((item) => typeof item.id === 'string' && typeof item.brand === 'string')
      .map((item) => ({
        id: String(item.id),
        brand: String(item.brand),
        last4: typeof item.last4 === 'string' ? item.last4 : '',
        expMonth: typeof item.expMonth === 'number' ? item.expMonth : null,
        expYear: typeof item.expYear === 'number' ? item.expYear : null,
        isDefault: Boolean(item.isDefault),
        funding: typeof item.funding === 'string' ? item.funding : null,
        country: typeof item.country === 'string' ? item.country : null,
        billingName: typeof item.billingName === 'string' ? item.billingName : null,
      })) as StripePaymentMethodSummary[];

    const result: ListPaymentMethodsResult = {
      customerId: typeof response.customerId === 'string' ? response.customerId : customerId,
      methods,
      count: typeof response.count === 'number' ? response.count : methods.length,
      customerExists: true,
    };
    // Cachea éxito para próximos opens instantáneos (no en tests)
    if (!IS_TEST_ENV) {
      writeMethodsMemoryCache(customerId, result);
      void writeMethodsPersistentCache(customerId, result);
    }
    return result;
  } catch (error) {
    if (signal?.aborted) {
      if (__DEV__) console.log(`[listPaymentMethods] aborted for ${customerId}`);
      // No cachear aborts; retorna vacío pero sin borrar cache previo
      return { customerId, methods: [], count: 0, customerExists: false };
    }
    if (__DEV__) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.warn(`[listPaymentMethods] call failed for ${customerId}: ${message}`);
    }
    // Contrato: nunca lanza, retorna vacío para que la UI no se rompa (ver tests)
    return { customerId, methods: [], count: 0, customerExists: false };
  }
};

// Prefetch helper para App.tsx / pantallas — no bloquea UI, usa cache
export const prefetchStripePaymentMethods = (customerId: string | null | undefined): void => {
  const trimmed = customerId?.trim();
  if (!trimmed) return;
  // si ya está en memoria y fresco, no prefetch
  if (readMethodsMemoryCache(trimmed)) return;
  void listStripePaymentMethods({ customerId: trimmed }, { useCache: false }).catch(() => undefined);
};

export default createPaymentIntent;
