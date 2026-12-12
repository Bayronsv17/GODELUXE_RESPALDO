import { TRIPS_API_URL } from '../config/env';
import { getAuthBearerToken } from './authService';

export interface EstimatePoint {
  lat: number;
  lng: number;
}

export interface EstimateTripInput {
  origin: EstimatePoint;
  destination: EstimatePoint;
  rideType: string;
}

export interface EstimateTripResult {
  amount: number;
  distanceKm: number;
}

const DEFAULT_TIMEOUT_MS = 8_000;

const isFiniteCoordinate = (value: number, min: number, max: number): boolean =>
  Number.isFinite(value) && value >= min && value <= max;

const ensurePoint = (label: string, point: EstimatePoint): void => {
  if (!isFiniteCoordinate(point.lat, -90, 90)) {
    throw new Error(`estimateTrip: ${label}.lat fuera de rango`);
  }

  if (!isFiniteCoordinate(point.lng, -180, 180)) {
    throw new Error(`estimateTrip: ${label}.lng fuera de rango`);
  }
};

const resolveEndpoint = (): string => {
  const trips = TRIPS_API_URL?.trim();
  if (!trips) {
    throw new Error('estimateTrip: configura TRIPS_API_URL');
  }

  const normalizedTrips = trips.replace(/\/+$/, '');
  if (normalizedTrips.endsWith('/trips')) {
    return `${normalizedTrips}/estimate`;
  }

  return `${normalizedTrips}/trips/estimate`;
};

const toNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const parseEstimate = (payload: unknown): EstimateTripResult => {
  if (!payload || typeof payload !== 'object') {
    throw new Error('estimateTrip: respuesta inválida');
  }

  const record = payload as Record<string, unknown>;

  const amount =
    toNumber(record.fareTotal) ??
    toNumber(record.price) ??
    toNumber(record.amount) ??
    toNumber((record.estimatedFare as Record<string, unknown> | undefined)?.amount);

  const distanceKm =
    toNumber(record.distance) ??
    toNumber(record.distanceKm) ??
    toNumber(record.km) ??
    (() => {
      const distanceMeters = toNumber(record.distance_m);
      if (distanceMeters === null) return null;
      return distanceMeters / 1000;
    })();

  if (amount === null || amount <= 0) {
    throw new Error('estimateTrip: la respuesta no incluye una tarifa válida');
  }

  if (distanceKm === null || distanceKm <= 0) {
    throw new Error('estimateTrip: la respuesta no incluye una distancia válida');
  }

  return {
    amount,
    distanceKm: Number(distanceKm.toFixed(2)),
  };
};

export const estimateTrip = async (input: EstimateTripInput): Promise<EstimateTripResult> => {
  ensurePoint('origin', input.origin);
  ensurePoint('destination', input.destination);

  const endpoint = resolveEndpoint();
  const abortController = new AbortController();
  const timeoutId = setTimeout(() => abortController.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const bearerToken = await getAuthBearerToken();

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
      },
      body: JSON.stringify(input),
      signal: abortController.signal,
    });

    const raw = await response.text();
    if (!response.ok) {
      throw new Error(raw || `estimateTrip: HTTP ${response.status}`);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new Error('estimateTrip: respuesta JSON inválida');
    }

    return parseEstimate(payload);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('estimateTrip: timeout al calcular tarifa');
    }

    throw error instanceof Error ? error : new Error('estimateTrip: error desconocido');
  } finally {
    clearTimeout(timeoutId);
  }
};

export default estimateTrip;
