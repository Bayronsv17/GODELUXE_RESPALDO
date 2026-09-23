import { fetchAuthSession } from 'aws-amplify/auth';
import { APP_CONFIG } from '../config/appConfig';
import { getDriverCommandSession } from './driverSessionService';
import type {
  Car,
  DriverActiveTripSnapshot,
  DriverAvailabilityResult,
  DriverCarProvisionResult,
  DriverConnectSession,
  DriverBackupSetupIntent,
  DriverLocationResult,
  DriverMessagePage,
  DriverOnboardingResult,
  DriverOnboardingLink,
  DriverOfferPage,
  DriverPayoutPage,
  DriverPrivateProfile,
  DriverAccountSnapshot,
  DriverSOSAlertResult,
  DriverTripMutationResult,
  DriverTripHistoryPage,
  DriverTripTransition,
  DriverWalletSummary,
  Order,
  VehicleTier,
} from '../types';

type QueryValue = string | number | boolean | null | undefined;

interface DriverApiRequestOptions {
  timeoutMs?: number;
  method?: 'GET' | 'POST' | 'PUT';
  query?: Record<string, QueryValue>;
  body?: Record<string, unknown>;
  signal?: AbortSignal;
  requireDriverSession?: boolean;
}

interface DriverPositionInput {
  latitude: number;
  longitude: number;
  heading?: number | null;
  accuracy?: number | null;
  timestamp?: number;
}

export class DriverApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryable: boolean;
  readonly details: Readonly<Record<string, unknown>> | null;
  readonly requestId: string | null;

  constructor(message: string, options: {
    code?: string;
    status?: number;
    retryable?: boolean;
    details?: Readonly<Record<string, unknown>> | null;
    requestId?: string | null;
  } = {}) {
    super(message);
    this.name = 'DriverApiError';
    this.code = options.code ?? 'DRIVER_API_ERROR';
    this.status = options.status ?? 0;
    this.retryable = options.retryable ?? false;
    this.details = options.details ?? null;
    this.requestId = options.requestId ?? null;
  }
}

const getBaseUrl = (): string => {
  const value = APP_CONFIG.REST_API.DRIVER_BASE_URL?.trim().replace(/\/+$/, '');
  if (!value) {
    throw new DriverApiError('DRIVER_API_URL no esta configurada.', {
      code: 'DRIVER_API_NOT_CONFIGURED',
    });
  }
  return value;
};

const requireBearerToken = async (): Promise<string> => {
  const session = await fetchAuthSession();
  const token = session.tokens?.idToken?.toString() ?? session.tokens?.accessToken?.toString();
  if (!token) {
    throw new DriverApiError('La sesion del conductor no es valida.', {
      code: 'DRIVER_SESSION_REQUIRED',
      status: 401,
    });
  }
  return token;
};

const buildUrl = (path: string, query?: Record<string, QueryValue>): string => {
  const url = new URL(`${getBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`);
  Object.entries(query ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.append(key, String(value));
    }
  });
  return url.toString();
};

const parsePayload = async (response: Response): Promise<Record<string, any>> => {
  const text = await response.text();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not-an-object');
    }
    return parsed;
  } catch {
    throw new DriverApiError('El backend del conductor devolvio una respuesta invalida.', {
      code: 'INVALID_DRIVER_API_RESPONSE',
      status: response.status,
      retryable: response.status >= 500,
    });
  }
};

const request = async <T>(path: string, options: DriverApiRequestOptions = {}): Promise<T> => {
  const token = await requireBearerToken();
  const requestBody = options.body && options.requireDriverSession
    ? {
      ...(await getDriverCommandSession()),
      command: options.body,
    }
    : options.body;
  const controller = new AbortController();
  const relayAbort = () => controller.abort();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs ?? APP_CONFIG.REST_API.TIMEOUT_MS);
  options.signal?.addEventListener('abort', relayAbort);

  try {
    const response = await fetch(buildUrl(path, options.query), {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(requestBody ? { 'Content-Type': 'application/json' } : {}),
      },
      body: requestBody ? JSON.stringify(requestBody) : undefined,
      signal: controller.signal,
    });
    const payload = await parsePayload(response);
    if (!response.ok) {
      const errorPayload = payload.error && typeof payload.error === 'object'
        ? payload.error as Record<string, unknown>
        : null;
      const errorDetails = errorPayload?.details
        && typeof errorPayload.details === 'object'
        && !Array.isArray(errorPayload.details)
        ? errorPayload.details as Record<string, unknown>
        : null;
      throw new DriverApiError(
        typeof errorPayload?.message === 'string'
          ? errorPayload.message
          : typeof payload.message === 'string'
            ? payload.message
          : 'El backend del conductor rechazo la operacion.',
        {
          code: typeof errorPayload?.code === 'string'
            ? errorPayload.code
            : typeof payload.code === 'string' ? payload.code : `HTTP_${response.status}`,
          status: response.status,
          retryable: response.status === 408 || response.status === 429 || response.status >= 500,
          details: errorDetails,
          requestId: typeof errorPayload?.requestId === 'string' ? errorPayload.requestId : null,
        },
      );
    }
    return payload as T;
  } catch (error) {
    if (error instanceof DriverApiError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new DriverApiError('La operacion del conductor excedio el tiempo de espera.', {
        code: 'DRIVER_API_TIMEOUT',
        status: 408,
        retryable: true,
      });
    }
    throw new DriverApiError('No fue posible conectar con el backend del conductor.', {
      code: 'DRIVER_API_NETWORK_ERROR',
      retryable: true,
    });
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', relayAbort);
  }
};

const isOrder = (value: unknown): value is Order => {
  const order = value as Partial<Order> | null;
  return Boolean(
    order &&
    typeof order.id === 'string' &&
    typeof order.type === 'string' &&
    typeof order.userId === 'string' &&
    typeof order.originLatitude === 'number' &&
    typeof order.originLongitude === 'number' &&
    typeof order.destLatitude === 'number' &&
    typeof order.destLongitude === 'number',
  );
};

const isCar = (value: unknown): value is Car => {
  const car = value as Partial<Car> | null;
  return Boolean(
    car &&
    typeof car.id === 'string' &&
    typeof car.userId === 'string' &&
    typeof car.type === 'string' &&
    typeof car.isActive === 'boolean',
  );
};

const TRIP_MUTATION_STATUSES = new Set([
  'ACCEPTED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED',
]);

const requireTripMutation = (payload: unknown): DriverTripMutationResult => {
  const result = payload as Partial<DriverTripMutationResult> | null;
  if (
    !result ||
    typeof result.orderId !== 'string' ||
    typeof result.carId !== 'string' ||
    typeof result.status !== 'string' ||
    !TRIP_MUTATION_STATUSES.has(result.status) ||
    typeof result.updatedAt !== 'string' ||
    !isOrder(result.order) ||
    !isCar(result.car) ||
    result.order.id !== result.orderId ||
    result.order.carId !== result.carId ||
    result.order.status !== result.status ||
    result.order.updatedAt !== result.updatedAt ||
    result.car.id !== result.carId
  ) {
    throw new DriverApiError('El backend devolvio un resultado de viaje invalido.', {
      code: 'INVALID_TRIP_MUTATION_RESPONSE',
    });
  }
  return result as DriverTripMutationResult;
};

export const listDriverOffers = async ({
  carId,
  vehicleTier,
  latitude,
  longitude,
  limit = 25,
  nextToken,
  signal,
}: {
  carId: string;
  vehicleTier: VehicleTier;
  latitude: number;
  longitude: number;
  limit?: number;
  nextToken?: string | null;
  signal?: AbortSignal;
}): Promise<DriverOfferPage> => {
  const payload = await request<DriverOfferPage>('/driver/offers', {
    query: { carId, vehicleTier, lat: latitude, lng: longitude, limit, nextToken },
    signal,
  });
  if (!Array.isArray(payload.items) || !payload.items.every(isOrder)) {
    throw new DriverApiError('La lista de solicitudes no cumple el contrato.', {
      code: 'INVALID_OFFERS_RESPONSE',
    });
  }
  return { items: payload.items, nextToken: typeof payload.nextToken === 'string' ? payload.nextToken : null };
};

export const getActiveDriverTrip = async (carId: string, signal?: AbortSignal): Promise<DriverActiveTripSnapshot> => {
  const payload = await request<DriverActiveTripSnapshot>('/driver/trips/active', {
    query: { carId },
    signal,
  });
  if (
    (payload.order !== null && !isOrder(payload.order)) ||
    (payload.car !== null && (!isCar(payload.car) || payload.car.id !== carId)) ||
    (payload.order !== null && (
      payload.car === null ||
      payload.order.carId !== payload.car.id ||
      payload.car.orderID !== payload.order.id
    ))
  ) {
    throw new DriverApiError('El viaje activo no cumple el contrato.', {
      code: 'INVALID_ACTIVE_TRIP_RESPONSE',
    });
  }
  return payload;
};

export const provisionDriverCar = async ({
  vehicleTier,
  latitude,
  longitude,
  idempotencyKey,
}: {
  vehicleTier: VehicleTier | string;
  latitude?: number;
  longitude?: number;
  idempotencyKey: string;
}): Promise<DriverCarProvisionResult> => {
  const payload = await request<Partial<DriverCarProvisionResult>>('/driver/car', {
    method: 'PUT',
    requireDriverSession: true,
    body: {
      vehicleTier,
      ...(latitude !== undefined ? { latitude, longitude } : {}),
      idempotencyKey,
    },
  });
  if (!isCar(payload.car) || typeof payload.carId !== 'string' || payload.car.id !== payload.carId || typeof payload.created !== 'boolean' || typeof payload.updatedAt !== 'string') {
    throw new DriverApiError('La provision del vehiculo no cumple el contrato.', { code: 'INVALID_CAR_PROVISION_RESPONSE' });
  }
  return payload as DriverCarProvisionResult;
};

export const completeDriverOnboarding = async ({
  email,
  idempotencyKey,
}: {
  email: string;
  idempotencyKey: string;
}): Promise<DriverOnboardingResult> => {
  const payload = await request<Partial<DriverOnboardingResult>>('/driver/onboarding', {
    method: 'POST',
    requireDriverSession: true,
    body: { email, idempotencyKey },
  });
  if (
    typeof payload.providerId !== 'string' ||
    typeof payload.userId !== 'string' ||
    !['PENDING_APPROVAL', 'APPROVED'].includes(String(payload.status)) ||
    typeof payload.updatedAt !== 'string'
  ) {
    throw new DriverApiError('El backend no confirmo el onboarding del conductor.', {
      code: 'INVALID_DRIVER_ONBOARDING_RESPONSE',
    });
  }
  return payload as DriverOnboardingResult;
};

export const claimDriverTrip = async ({
  orderId,
  carId,
  idempotencyKey,
}: {
  orderId: string;
  carId: string;
  idempotencyKey: string;
}): Promise<DriverTripMutationResult> => requireTripMutation(await request<unknown>(
  `/driver/trips/${encodeURIComponent(orderId)}/claim`,
  { method: 'POST', body: { carId, idempotencyKey }, requireDriverSession: true },
));

export const declineDriverOffer = async ({
  orderId,
  carId,
  idempotencyKey,
}: {
  orderId: string;
  carId: string;
  idempotencyKey: string;
}): Promise<{ orderId: string; declinedUntil: string }> => {
  const payload = await request<{ orderId: string; declinedUntil?: string; cooldownUntil?: string }>(
    `/driver/offers/${encodeURIComponent(orderId)}/decline`,
    { method: 'POST', body: { carId, idempotencyKey }, requireDriverSession: true },
  );
  const declinedUntil = payload.declinedUntil ?? payload.cooldownUntil;
  if (payload.orderId !== orderId || typeof declinedUntil !== 'string') {
    throw new DriverApiError('El rechazo no cumple el contrato del backend.', {
      code: 'INVALID_DECLINE_RESPONSE',
    });
  }
  return { orderId: payload.orderId, declinedUntil };
};

export const transitionDriverTrip = async ({
  orderId,
  carId,
  toStatus,
  idempotencyKey,
  reason,
}: {
  orderId: string;
  carId: string;
  toStatus: DriverTripTransition;
  idempotencyKey: string;
  reason?: string;
}): Promise<DriverTripMutationResult> => requireTripMutation(await request<unknown>(
  `/driver/trips/${encodeURIComponent(orderId)}/transition`,
  { method: 'POST', body: { carId, toStatus, idempotencyKey, ...(reason ? { reason } : {}) }, requireDriverSession: true },
));

export const submitDriverPassengerFeedback = async ({
  orderId,
  rating,
  comment,
  idempotencyKey,
}: {
  orderId: string;
  rating: number;
  comment?: string | null;
  idempotencyKey: string;
}): Promise<{ orderId: string; rating: number }> => {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new DriverApiError('La calificacion debe estar entre 1 y 5.', {
      code: 'INVALID_RATING',
    });
  }
  const payload = await request<{ orderId: string; rating: number }>(
    `/driver/trips/${encodeURIComponent(orderId)}/passenger-feedback`,
    {
      method: 'POST',
      requireDriverSession: true,
      body: { rating, ...(comment?.trim() ? { comment: comment.trim() } : {}), idempotencyKey },
    },
  );
  if (payload.orderId !== orderId || payload.rating !== rating) {
    throw new DriverApiError('La calificacion no cumple el contrato del backend.', {
      code: 'INVALID_FEEDBACK_RESPONSE',
    });
  }
  return payload;
};

export const sendDriverTripMessage = async ({
  orderId,
  content,
  iv,
  clientMessageId,
  idempotencyKey,
}: {
  orderId: string;
  content: string;
  iv: string;
  clientMessageId: string;
  idempotencyKey: string;
}): Promise<{
  id: string;
  orderId: string;
  senderId: string;
  senderRole: 'DRIVER';
  content: string;
  iv: string;
  createdAt: string;
}> => {
  const payload = await request<Record<string, unknown>>(
    `/driver/trips/${encodeURIComponent(orderId)}/messages`,
    { method: 'POST', body: { content, iv, clientMessageId, idempotencyKey }, requireDriverSession: true },
  );
  if (
    typeof payload.id !== 'string' ||
    payload.orderId !== orderId ||
    typeof payload.senderId !== 'string' ||
    payload.senderRole !== 'DRIVER' ||
    typeof payload.createdAt !== 'string'
  ) {
    throw new DriverApiError('El mensaje no cumple el contrato del backend.', {
      code: 'INVALID_CHAT_MESSAGE_RESPONSE',
    });
  }
  return payload as {
    id: string; orderId: string; senderId: string; senderRole: 'DRIVER';
    content: string; iv: string; createdAt: string;
  };
};

const isDriverMessageRecord = (value: unknown): boolean => {
  const message = value as Record<string, unknown> | null;
  return Boolean(
    message &&
    typeof message.id === 'string' &&
    typeof message.orderId === 'string' &&
    typeof message.senderId === 'string' &&
    ['DRIVER', 'PASSENGER', 'PROVIDER'].includes(String(message.senderRole)) &&
    typeof message.content === 'string' &&
    typeof message.iv === 'string' &&
    typeof message.createdAt === 'string',
  );
};

export const listDriverMessages = async ({
  orderId,
  limit = 50,
  nextToken,
  signal,
}: {
  orderId: string;
  limit?: number;
  nextToken?: string | null;
  signal?: AbortSignal;
}): Promise<DriverMessagePage> => {
  const path = orderId.startsWith('support-')
    ? '/driver/support/messages'
    : `/driver/trips/${encodeURIComponent(orderId)}/messages`;
  const payload = await request<DriverMessagePage>(path, {
    query: { limit, nextToken },
    signal,
  });
  if (
    !Array.isArray(payload.items) ||
    !payload.items.every(item => isDriverMessageRecord(item) && item.orderId === orderId)
  ) {
    throw new DriverApiError('El historial de mensajes no cumple el contrato del backend.', {
      code: 'INVALID_CHAT_HISTORY_RESPONSE',
    });
  }
  return {
    items: payload.items,
    nextToken: typeof payload.nextToken === 'string' ? payload.nextToken : null,
  };
};

const isPrivateDriverProfile = (value: unknown): value is DriverPrivateProfile => {
  const profile = value as Record<string, any> | null;
  const documents = profile?.documents as Record<string, unknown> | null;
  return Boolean(
    profile &&
    typeof profile.userId === 'string' &&
    typeof profile.phone === 'string' &&
    typeof profile.firstName === 'string' &&
    typeof profile.lastName === 'string' &&
    typeof profile.city === 'string' &&
    typeof profile.curp === 'string' &&
    typeof profile.vehicleBrand === 'string' &&
    typeof profile.vehicleModel === 'string' &&
    typeof profile.vehicleYear === 'string' &&
    typeof profile.vehiclePlate === 'string' &&
    typeof profile.vehicleTier === 'string' &&
    typeof profile.licenseNumberText === 'string' &&
    typeof profile.autoColor === 'string' &&
    typeof profile.createdAt === 'string' &&
    documents &&
    typeof documents.profilePhotoUri === 'string' &&
    typeof documents.licensePhotoUri === 'string' &&
    typeof documents.inePhotoUri === 'string' &&
    (documents.ineBackPhotoUri === undefined || typeof documents.ineBackPhotoUri === 'string') &&
    typeof documents.circulationCardPhotoUri === 'string'
  );
};

const isDriverProviderSnapshot = (value: unknown): value is DriverAccountSnapshot['provider'] => {
  if (!value || typeof value !== 'object') return false;
  const provider = value as Record<string, unknown>;
  return (
    typeof provider.userId === 'string' &&
    ['PENDING_APPROVAL', 'APPROVED', 'REJECTED'].includes(String(provider.status)) &&
    (provider.rejectionReason === null || typeof provider.rejectionReason === 'string') &&
    (provider.earningsMultiplier === null || typeof provider.earningsMultiplier === 'number') &&
    (provider.createdAt === null || typeof provider.createdAt === 'string')
  );
};

export const getDriverAccountSnapshot = async (): Promise<DriverAccountSnapshot> => {
  const payload = await request<{ profile?: unknown; provider?: unknown }>('/driver/profile');
  const profile = payload.profile === null
    ? null
    : isPrivateDriverProfile(payload.profile) ? payload.profile : undefined;
  if (profile === undefined) {
    throw new DriverApiError('El perfil privado no cumple el contrato del backend.', {
      code: 'INVALID_DRIVER_PROFILE_RESPONSE',
    });
  }

  // Older sandbox versions returned only `profile`. Keep the response readable
  // so the caller can fall back while the authenticated provider projection is deployed.
  const provider = payload.provider === undefined || payload.provider === null
    ? null
    : isDriverProviderSnapshot(payload.provider) ? payload.provider : undefined;
  if (provider === undefined) {
    throw new DriverApiError('El estado del conductor no cumple el contrato del backend.', {
      code: 'INVALID_DRIVER_PROVIDER_RESPONSE',
    });
  }
  return { profile, provider };
};

export const getDriverPrivateProfile = async (): Promise<DriverPrivateProfile | null> => {
  return (await getDriverAccountSnapshot()).profile;
};

export const upsertDriverPrivateProfile = async ({
  profile,
  stripeTermsVersion,
  idempotencyKey,
}: {
  profile: DriverPrivateProfile;
  stripeTermsVersion?: string;
  idempotencyKey: string;
}): Promise<DriverPrivateProfile> => {
  const payload = await request<{ profile?: unknown }>('/driver/profile', {
    method: 'PUT',
    body: { ...profile, userId: undefined, updatedAt: undefined, stripeTermsVersion, idempotencyKey },
  });
  if (!isPrivateDriverProfile(payload.profile) || payload.profile.userId !== profile.userId) {
    throw new DriverApiError('El backend no confirmo el perfil privado del conductor.', {
      code: 'INVALID_DRIVER_PROFILE_RESPONSE',
    });
  }
  return payload.profile;
};

export const sendDriverSupportMessage = async ({
  content,
  iv,
  clientMessageId,
  idempotencyKey,
}: {
  content: string;
  iv: string;
  clientMessageId: string;
  idempotencyKey: string;
}): Promise<{
  id: string;
  orderId: string;
  senderId: string;
  senderRole: 'DRIVER';
  content: string;
  iv: string;
  createdAt: string;
}> => {
  const payload = await request<Record<string, unknown>>('/driver/support/messages', {
    method: 'POST',
    requireDriverSession: true,
    body: { content, iv, clientMessageId, idempotencyKey },
  });
  if (
    typeof payload.id !== 'string' ||
    typeof payload.orderId !== 'string' ||
    !payload.orderId.startsWith('support-') ||
    typeof payload.senderId !== 'string' ||
    payload.senderRole !== 'DRIVER' ||
    typeof payload.createdAt !== 'string'
  ) {
    throw new DriverApiError('El mensaje de soporte no cumple el contrato del backend.', {
      code: 'INVALID_SUPPORT_MESSAGE_RESPONSE',
    });
  }
  return payload as {
    id: string; orderId: string; senderId: string; senderRole: 'DRIVER';
    content: string; iv: string; createdAt: string;
  };
};

export const setDriverAvailability = async ({
  carId,
  isAvailable,
  position,
  idempotencyKey,
}: {
  carId: string;
  isAvailable: boolean;
  position?: DriverPositionInput | null;
  idempotencyKey: string;
}): Promise<DriverAvailabilityResult> => {
  const availabilityPosition = position
    ? {
      ...(position.latitude !== undefined ? { latitude: position.latitude } : {}),
      ...(position.longitude !== undefined ? { longitude: position.longitude } : {}),
      ...(position.heading !== undefined ? { heading: position.heading } : {}),
    }
    : {};
  const payload = await request<DriverAvailabilityResult>('/driver/availability', {
    method: 'PUT',
    requireDriverSession: true,
    body: {
      carId,
      isAvailable,
      idempotencyKey,
      ...availabilityPosition,
    },
  });
  if (!isCar(payload.car) || payload.car.id !== carId) {
    throw new DriverApiError('La disponibilidad no devolvio un vehiculo valido.', {
      code: 'INVALID_AVAILABILITY_RESPONSE',
    });
  }
  return payload;
};

export const reportDriverPosition = async ({
  carId,
  position,
  idempotencyKey,
}: {
  carId: string;
  position: DriverPositionInput;
  idempotencyKey: string;
}): Promise<DriverLocationResult> => {
  const timestamp = typeof position.timestamp === 'number'
    ? new Date(position.timestamp).toISOString()
    : new Date().toISOString();
  const payload = await request<DriverLocationResult>('/driver/location', {
    method: 'PUT',
    requireDriverSession: true,
    body: { carId, ...position, timestamp, idempotencyKey },
  });
  if (
    !isCar(payload.car) ||
    payload.car.id !== carId ||
    !['PENDING', 'SYNCED', 'DEGRADED'].includes(payload.nearbyProjection)
  ) {
    throw new DriverApiError('La ubicacion no cumple el contrato del backend.', {
      code: 'INVALID_LOCATION_RESPONSE',
    });
  }
  return payload;
};

export const createDriverSOSAlert = async ({
  carId,
  orderId,
  position,
  idempotencyKey,
}: {
  carId: string;
  orderId?: string | null;
  position?: Pick<DriverPositionInput, 'latitude' | 'longitude'> | null;
  idempotencyKey: string;
}): Promise<DriverSOSAlertResult> => {
  const payload = await request<Partial<DriverSOSAlertResult>>('/driver/emergency/sos', {
    method: 'POST',
    requireDriverSession: true,
    body: {
      carId,
      ...(orderId ? { orderId } : {}),
      ...(position ? { latitude: position.latitude, longitude: position.longitude } : {}),
      idempotencyKey,
    },
  });
  if (
    typeof payload.alertId !== 'string' ||
    payload.status !== 'PENDING' ||
    typeof payload.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(payload.createdAt)) ||
    payload.carId !== carId ||
    (payload.orderId !== null && typeof payload.orderId !== 'string') ||
    (orderId && payload.orderId !== orderId)
  ) {
    throw new DriverApiError('La alerta SOS no cumple el contrato del backend.', {
      code: 'INVALID_SOS_RESPONSE',
    });
  }
  return payload as DriverSOSAlertResult;
};

export const getDriverWallet = async ({ refreshStripe = false }: { refreshStripe?: boolean } = {}): Promise<DriverWalletSummary> => {
  const payload = await request<DriverWalletSummary>('/driver/wallet', {
    query: refreshStripe ? { refreshStripe: true } : undefined,
  });
  const accountStatuses = new Set(['NOT_CONNECTED', 'PENDING_VERIFICATION', 'VERIFIED', 'RESTRICTED', 'ACTIVE']);
  const account = payload.account;
  if (
    !Number.isSafeInteger(payload.availableCents) ||
    !Number.isSafeInteger(payload.pendingCents) || payload.pendingCents < 0 ||
    !Number.isSafeInteger(payload.cashCommissionDueCents) || payload.cashCommissionDueCents < 0 ||
    payload.currency !== 'MXN' ||
    typeof payload.isBlocked !== 'boolean' ||
    (account !== null && (
      typeof account !== 'object' ||
      !accountStatuses.has(String(account.status)) ||
      typeof account.chargesEnabled !== 'boolean' ||
      typeof account.payoutsEnabled !== 'boolean' ||
      (account.accountId !== undefined && typeof account.accountId !== 'string') ||
      (account.requirements !== undefined && account.requirements !== null && (
        !Array.isArray(account.requirements) || !account.requirements.every(value => typeof value === 'string')
      )) ||
      (account.bankLast4 !== undefined && account.bankLast4 !== null && typeof account.bankLast4 !== 'string') ||
      (account.bankName !== undefined && account.bankName !== null && typeof account.bankName !== 'string')
    )) || (
      payload.cashPolicy !== undefined && (
        !payload.cashPolicy ||
        !Number.isSafeInteger(payload.cashPolicy.debtLimitCents) ||
        !Number.isSafeInteger(payload.cashPolicy.netBalanceCents) ||
        typeof payload.cashPolicy.cashTripsAllowed !== 'boolean'
      )
    ) || (
      payload.backupMethod !== undefined && (
        !payload.backupMethod ||
        !['ACTIVE', 'NOT_CONFIGURED'].includes(payload.backupMethod.status) ||
        (payload.backupMethod.last4 !== undefined && payload.backupMethod.last4 !== null && !/^\d{4}$/.test(payload.backupMethod.last4))
      )
    )
  ) {
    throw new DriverApiError('El saldo no cumple el contrato del backend.', {
      code: 'INVALID_WALLET_RESPONSE',
    });
  }
  return payload;
};

export const listDriverTripHistory = async ({
  limit = 10,
  nextToken,
  fromDate,
  signal,
}: {
  limit?: number;
  nextToken?: string | null;
  fromDate?: string;
  signal?: AbortSignal;
} = {}): Promise<DriverTripHistoryPage> => {
  const payload = await request<DriverTripHistoryPage>('/driver/trips/history', {
    query: { limit, nextToken, fromDate },
    signal,
  });
  if (!Array.isArray(payload.items) || !payload.items.every(isOrder)) {
    throw new DriverApiError('El historial de viajes no cumple el contrato.', {
      code: 'INVALID_TRIP_HISTORY_RESPONSE',
    });
  }
  return { items: payload.items, nextToken: typeof payload.nextToken === 'string' ? payload.nextToken : null };
};

export const createDriverOnboardingLink = async ({
  returnUrl,
  refreshUrl,
  idempotencyKey,
}: {
  returnUrl?: string;
  refreshUrl?: string;
  idempotencyKey: string;
}): Promise<DriverOnboardingLink> => {
  // Stripe Account Links require HTTPS return URLs. The API owns these
  // callback endpoints and can redirect to the app's deep link after it has
  // recorded the result; custom schemes are deliberately never sent to
  // Stripe directly.
  const baseUrl = getBaseUrl();
  const payload = await request<DriverOnboardingLink>('/driver/wallet/onboarding-link', {
    method: 'POST',
    requireDriverSession: true,
    body: {
      returnUrl: returnUrl ?? `${baseUrl}/driver/wallet/redirect?status=success`,
      refreshUrl: refreshUrl ?? `${baseUrl}/driver/wallet/redirect?status=refresh`,
      idempotencyKey,
    },
  });
  if (typeof payload.url !== 'string' || !/^https:\/\//.test(payload.url) || typeof payload.expiresAt !== 'string') {
    throw new DriverApiError('El enlace de vinculacion bancaria no es valido.', {
      code: 'INVALID_ONBOARDING_LINK_RESPONSE',
    });
  }
  return payload;
};

export const createDriverConnectSession = async ({
  idempotencyKey,
}: {
  idempotencyKey: string;
}): Promise<DriverConnectSession> => {
  const payload = await request<DriverConnectSession>('/driver/wallet/connect-session', {
    method: 'POST',
    requireDriverSession: true,
    body: { idempotencyKey },
  });
  if (
    typeof payload.clientSecret !== 'string' || payload.clientSecret.length < 16 ||
    typeof payload.accountId !== 'string' || !payload.accountId.startsWith('acct_') ||
    typeof payload.expiresAt !== 'string' || !Number.isFinite(Date.parse(payload.expiresAt))
  ) {
    throw new DriverApiError('La sesion segura de vinculacion bancaria no es valida.', {
      code: 'INVALID_CONNECT_SESSION_RESPONSE',
    });
  }
  return payload;
};

export const attachDriverBankAccount = async ({ clabe, idempotencyKey }: { clabe: string; idempotencyKey: string }) => {
  const payload = await request<{ accountId: string; bankAccountId: string; clabeLast4: string; status: string }>('/driver/wallet/bank-account', {
    method: 'POST', requireDriverSession: true, timeoutMs: 28000, body: { clabe, idempotencyKey },
  });
  if (!payload.accountId || !payload.bankAccountId || !/^\d{4}$/.test(payload.clabeLast4)) throw new DriverApiError('La cuenta bancaria no fue confirmada.', { code: 'INVALID_BANK_ACCOUNT_RESPONSE' });
  return payload;
};

export const submitSavedDriverIdentityDocument = async () => {
  const payload = await request<{ status: string; submitted: boolean; documentAttached?: boolean }>('/driver/wallet/identity', {
    method: 'POST', requireDriverSession: true, timeoutMs: 28000,
    body: { saved: true, consent: true, idempotencyKey: `saved-identity-${Date.now()}` },
  });
  if (!['NOT_REQUIRED', 'REQUIRED', 'PENDING', 'VERIFIED'].includes(payload.status) || typeof payload.submitted !== 'boolean') {
    throw new DriverApiError('Stripe no confirmó el estado de la identificación.', { code: 'INVALID_IDENTITY_RESPONSE' });
  }
  return payload;
};

export const listDriverPayouts = async (nextToken?: string | null): Promise<DriverPayoutPage> => {
  const payload = await request<DriverPayoutPage>('/driver/payouts', { query: { nextToken } });
  const payoutStatuses = new Set(['PENDING', 'IN_TRANSIT', 'PAID', 'FAILED', 'CANCELED']);
  const validDate = (value: unknown) => value === undefined || value === null || (
    typeof value === 'string' && Number.isFinite(Date.parse(value))
  );
  const validPayout = (value: unknown) => {
    const payout = value as DriverPayoutPage['items'][number] | null;
    return Boolean(
      payout &&
      typeof payout.id === 'string' && payout.id.startsWith('po_') &&
      Number.isSafeInteger(payout.amountCents) && payout.amountCents > 0 &&
      payout.currency === 'MXN' &&
      payoutStatuses.has(payout.status) &&
      validDate(payout.scheduledAt) &&
      validDate(payout.paidAt) &&
      validDate(payout.estimatedArrivalAt) &&
      (payout.failureReason === undefined || payout.failureReason === null || typeof payout.failureReason === 'string') &&
      (payout.destinationLast4 === undefined || payout.destinationLast4 === null || /^\d{4}$/.test(payout.destinationLast4)) &&
      (payout.destinationBankName === undefined || payout.destinationBankName === null || typeof payout.destinationBankName === 'string'),
    );
  };
  if (!Array.isArray(payload.items) || !payload.items.every(validPayout)) {
    throw new DriverApiError('El historial de pagos no cumple el contrato.', {
      code: 'INVALID_PAYOUTS_RESPONSE',
    });
  }
  return { items: payload.items, nextToken: typeof payload.nextToken === 'string' ? payload.nextToken : null };
};

export const createDriverBackupMethodLink = async ({
  successUrl,
  cancelUrl,
  consentAccepted = true,
  idempotencyKey,
}: {
  successUrl?: string;
  cancelUrl?: string;
  consentAccepted?: boolean;
  idempotencyKey: string;
}): Promise<DriverOnboardingLink & { customerId?: string }> => {
  const baseUrl = getBaseUrl();
  const payload = await request<DriverOnboardingLink & { customerId?: string }>('/driver/wallet/backup-method-link', {
    method: 'POST',
    requireDriverSession: true,
    body: {
      successUrl: successUrl ?? `${baseUrl}/driver/wallet/backup-redirect?status=success&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: cancelUrl ?? `${baseUrl}/driver/wallet/backup-redirect?status=cancel`,
      consentAccepted,
      idempotencyKey,
    },
  });
  if (typeof payload.url !== 'string' || !payload.url.startsWith('https://') || typeof payload.expiresAt !== 'string') {
    throw new DriverApiError('El enlace de tarjeta de respaldo no es válido.', { code: 'INVALID_BACKUP_LINK_RESPONSE' });
  }
  return payload;
};

/**
 * Requests a short-lived SetupIntent secret for Stripe's native PaymentSheet.
 * The app uses the secret only in memory and never receives card number/CVC
 * fields.  The backend intentionally does not replay or persist this secret.
 */
export const createDriverBackupSetupIntent = async ({
  consentAccepted = true,
  idempotencyKey,
}: {
  consentAccepted?: boolean;
  idempotencyKey: string;
}): Promise<DriverBackupSetupIntent> => {
  const payload = await request<DriverBackupSetupIntent>('/driver/wallet/backup-method/setup-intent', {
    method: 'POST',
    requireDriverSession: true,
    body: { consentAccepted, idempotencyKey },
  });
  if (
    typeof payload.setupIntentId !== 'string' || !/^seti_(?:test_|live_)?[A-Za-z0-9_]+$/.test(payload.setupIntentId) || payload.setupIntentId.includes('_secret_') ||
    typeof payload.clientSecret !== 'string' || !/^seti_[A-Za-z0-9_]+_secret_[A-Za-z0-9_]+$/.test(payload.clientSecret) ||
    !payload.clientSecret.startsWith(`${payload.setupIntentId}_secret_`) ||
    typeof payload.customerId !== 'string' || !payload.customerId.startsWith('cus_')
  ) {
    throw new DriverApiError('La sesión segura de tarjeta no es válida.', { code: 'INVALID_BACKUP_SETUP_INTENT_RESPONSE' });
  }
  return payload;
};

export const confirmDriverBackupSetupIntent = async ({ setupIntentId, idempotencyKey }: {
  setupIntentId: string;
  idempotencyKey: string;
}): Promise<{ backupMethod: NonNullable<DriverWalletSummary['backupMethod']> }> => {
  if (!/^seti_(?:test_|live_)?[A-Za-z0-9_]+$/.test(setupIntentId) || setupIntentId.includes('_secret_')) {
    throw new DriverApiError('La referencia de la tarjeta no es válida.', { code: 'INVALID_BACKUP_SETUP_INTENT_ID' });
  }
  const payload = await request<Record<string, unknown>>('/driver/wallet/backup-method/setup-confirm', {
    method: 'POST',
    requireDriverSession: true,
    body: { setupIntentId, idempotencyKey },
  });
  const method = payload.backupMethod as Partial<NonNullable<DriverWalletSummary['backupMethod']>> | null;
  if (!method || method.status !== 'ACTIVE'
    || typeof method.brand !== 'string' || !method.brand.trim()
    || typeof method.last4 !== 'string' || !/^\d{4}$/.test(method.last4)) {
    throw new DriverApiError('La tarjeta de respaldo no pudo confirmarse.', { code: 'INVALID_BACKUP_CONFIRM_RESPONSE' });
  }
  return { backupMethod: {
    status: 'ACTIVE', brand: method.brand, last4: method.last4,
    expMonth: Number.isInteger(method.expMonth) && method.expMonth! >= 1 && method.expMonth! <= 12 ? method.expMonth : null,
    expYear: Number.isInteger(method.expYear) && method.expYear! > 0 ? method.expYear : null,
  } };
};

export const confirmDriverBackupMethod = async ({ sessionId, idempotencyKey }: {
  sessionId: string;
  idempotencyKey: string;
}): Promise<Record<string, unknown>> => {
  const payload = await request<Record<string, unknown>>('/driver/wallet/backup-method/confirm', {
    method: 'POST',
    requireDriverSession: true,
    body: { sessionId, idempotencyKey },
  });
  if (!payload.backupMethod || typeof payload.backupMethod !== 'object') {
    throw new DriverApiError('La tarjeta de respaldo no pudo confirmarse.', { code: 'INVALID_BACKUP_CONFIRM_RESPONSE' });
  }
  return payload;
};
