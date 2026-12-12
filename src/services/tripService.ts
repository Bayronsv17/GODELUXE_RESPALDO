import { TRIPS_API_URL } from '../config/env';
import { getAuthBearerToken } from './authService';

export interface TripPoint {
  lat: number;
  lng: number;
}

export interface CreateTripPayload {
  origin: TripPoint;
  destination: TripPoint;
  price: number;
  scheduledFor?: string;
}

export interface CreateTripResponse {
  tripId: string;
  status: string;
  createdAt: string;
  /** Precio autoritativo calculado en el servidor (piso tarifario incluido). */
  price?: number;
}

export interface TripDetailResponse {
  id: string;
  status: string;
  createdAt: string;
  origin: TripPoint;
  destination: TripPoint;
}

export interface CreateTripOptions {
  endpoint?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

const ensurePoint = (label: string, point: TripPoint): void => {
  if (!Number.isFinite(point.lat) || point.lat < -90 || point.lat > 90) {
    throw new Error(`createTrip: ${label}.lat fuera de rango`);
  }

  if (!Number.isFinite(point.lng) || point.lng < -180 || point.lng > 180) {
    throw new Error(`createTrip: ${label}.lng fuera de rango`);
  }
};

const ensureValidPayload = ({ origin, destination, price, scheduledFor }: CreateTripPayload): void => {
  ensurePoint('origin', origin);
  ensurePoint('destination', destination);

  if (!Number.isFinite(price) || price <= 0) {
    throw new Error('createTrip: price debe ser mayor a 0');
  }

  if (scheduledFor != null) {
    const parsedDate = Date.parse(scheduledFor);
    if (Number.isNaN(parsedDate)) {
      throw new Error('createTrip: scheduledFor debe ser una fecha ISO válida');
    }
  }
};

const isCreateTripResponse = (value: unknown): value is CreateTripResponse => {
  if (!isRecord(value)) return false;

  const { tripId, status, createdAt, price } = value;
  const hasValidPrice =
    price === undefined ||
    (typeof price === 'number' && Number.isFinite(price) && price > 0);

  return (
    typeof tripId === 'string' &&
    UUID_V4_REGEX.test(tripId) &&
    typeof status === 'string' &&
    typeof createdAt === 'string' &&
    !Number.isNaN(Date.parse(createdAt)) &&
    hasValidPrice
  );
};

const isTripPoint = (value: unknown): value is TripPoint => {
  if (!isRecord(value)) return false;

  return typeof value.lat === 'number' && Number.isFinite(value.lat)
    && typeof value.lng === 'number' && Number.isFinite(value.lng);
};

const isTripDetailResponse = (value: unknown): value is TripDetailResponse => {
  if (!isRecord(value)) return false;

  const { id, status, createdAt, origin, destination } = value;

  return (
    typeof id === 'string' &&
    id.trim().length > 0 &&
    typeof status === 'string' &&
    typeof createdAt === 'string' &&
    !Number.isNaN(Date.parse(createdAt)) &&
    isTripPoint(origin) &&
    isTripPoint(destination)
  );
};

const resolveEndpoint = (endpoint?: string): string => {
  const resolvedEndpoint = endpoint?.trim() || TRIPS_API_URL?.trim();
  if (!resolvedEndpoint) {
    throw new Error('tripService: TRIPS_API_URL no está configurado');
  }

  return resolvedEndpoint.replace(/\/+$/, '');
};

const buildHeaders = async (headers?: Record<string, string>): Promise<Record<string, string>> => {
  const bearerToken = await getAuthBearerToken();

  return {
    ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
    ...(headers ?? {}),
  };
};

export const createTrip = async (
  payload: CreateTripPayload,
  options: CreateTripOptions = {},
): Promise<CreateTripResponse> => {
  ensureValidPayload(payload);

  const endpoint = resolveEndpoint(options.endpoint);

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const abortController = new AbortController();
  const relayAbort = () => abortController.abort();
  const timeoutId = setTimeout(() => abortController.abort(), timeoutMs);

  options.signal?.addEventListener('abort', relayAbort);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await buildHeaders(options.headers)),
      },
      body: JSON.stringify(payload),
      signal: abortController.signal,
    });

    const rawBody = await response.text();

    if (!response.ok) {
      throw new Error(rawBody || `createTrip: HTTP ${response.status}`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new Error('createTrip: respuesta JSON inválida');
    }

    if (!isCreateTripResponse(parsed)) {
      throw new Error('createTrip: contrato de respuesta inválido');
    }

    return parsed;
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('createTrip: timeout al crear el viaje');
    }

    throw error instanceof Error ? error : new Error('createTrip: error desconocido');
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', relayAbort);
  }
};

export const getTrip = async (
  tripId: string,
  options: CreateTripOptions = {},
): Promise<TripDetailResponse> => {
  const normalizedTripId = tripId.trim();
  if (!normalizedTripId) {
    throw new Error('getTrip: tripId es obligatorio');
  }

  const endpoint = `${resolveEndpoint(options.endpoint)}/${encodeURIComponent(normalizedTripId)}`;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const abortController = new AbortController();
  const relayAbort = () => abortController.abort();
  const timeoutId = setTimeout(() => abortController.abort(), timeoutMs);

  options.signal?.addEventListener('abort', relayAbort);

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: await buildHeaders(options.headers),
      signal: abortController.signal,
    });

    const rawBody = await response.text();

    if (!response.ok) {
      throw new Error(rawBody || `getTrip: HTTP ${response.status}`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new Error('getTrip: respuesta JSON inválida');
    }

    if (!isTripDetailResponse(parsed)) {
      throw new Error('getTrip: contrato de respuesta inválido');
    }

    return parsed;
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('getTrip: timeout al consultar el viaje');
    }

    throw error instanceof Error ? error : new Error('getTrip: error desconocido');
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', relayAbort);
  }
};

export default createTrip;