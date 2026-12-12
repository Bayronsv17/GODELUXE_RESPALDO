import { PASSENGER_TRIPS_API_URL } from '../config/env';
import { getAuthBearerToken } from './authService';

export interface DriverRatingSummary {
  rating: number | null;
  ratingCount: number;
}

export interface GetDriverRatingOptions {
  endpoint?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 8_000;

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

const isDriverRatingSummary = (value: unknown): value is DriverRatingSummary => {
  if (!isRecord(value)) return false;

  const { rating, ratingCount } = value;
  const hasValidRating =
    rating === null || (typeof rating === 'number' && Number.isFinite(rating));
  const hasValidRatingCount =
    typeof ratingCount === 'number' && Number.isInteger(ratingCount) && ratingCount >= 0;

  return hasValidRating && hasValidRatingCount;
};

const resolveEndpoint = (endpoint?: string): string => {
  const resolvedEndpoint = endpoint?.trim() || PASSENGER_TRIPS_API_URL?.trim();
  if (!resolvedEndpoint) {
    throw new Error('getDriverRating: PASSENGER_TRIPS_API_URL no está configurado');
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

export const getDriverRating = async (
  orderId: string,
  options: GetDriverRatingOptions = {},
): Promise<DriverRatingSummary> => {
  const normalizedOrderId = orderId.trim();
  if (!normalizedOrderId) {
    throw new Error('getDriverRating: orderId es obligatorio');
  }

  const endpoint = `${resolveEndpoint(options.endpoint)}/${encodeURIComponent(normalizedOrderId)}/driver-rating`;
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
      throw new Error(rawBody || `getDriverRating: HTTP ${response.status}`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new Error('getDriverRating: respuesta JSON inválida');
    }

    if (!isDriverRatingSummary(parsed)) {
      throw new Error('getDriverRating: contrato de respuesta inválido');
    }

    return parsed;
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('getDriverRating: timeout al consultar la calificación');
    }

    throw error instanceof Error ? error : new Error('getDriverRating: error desconocido');
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', relayAbort);
  }
};
