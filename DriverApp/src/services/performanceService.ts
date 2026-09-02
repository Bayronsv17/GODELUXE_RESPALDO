import { APP_CONFIG } from '../config/appConfig';
import { Order } from '../types/order';
import { getAuthBearerToken } from './authService';

export const PERFORMANCE_PAGE_SIZE = 10;

export interface PerformanceSummary {
  currency: string;
  netEarningsCents: number;
  completedTrips: number;
  settledTrips: number;
  averageNetPerSettledTripCents: number | null;
  totalDistanceKm: number;
  distanceTrips: number;
  netPerKmCents: number | null;
  averageRating: number | null;
  ratedTrips: number;
}

export interface PerformanceTripFinancial {
  status: 'SETTLED' | 'MISSING';
  grossCents?: number;
  platformFeeCents?: number;
  netCents?: number;
}

export interface PerformanceTrip extends Order {
  financial: PerformanceTripFinancial;
}

export interface PerformanceTripPage {
  items: PerformanceTrip[];
  nextToken: string | null;
  hasMore: boolean;
}

export interface PerformanceRangeRequest {
  fromDate: string;
  toDate: string;
  signal?: AbortSignal;
}

export interface PerformanceTripsRequest extends PerformanceRangeRequest {
  nextToken?: string | null;
}

export class PerformanceServiceError extends Error {
  code: string;
  status?: number;

  constructor(message: string, code: string, status?: number) {
    super(message);
    this.name = 'PerformanceServiceError';
    this.code = code;
    this.status = status;
  }
}

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const buildEndpoint = (path: string, params: URLSearchParams) => {
  const baseUrl = APP_CONFIG.REST_API.PAYMENTS_API_URL.replace(/\/$/, '');
  return `${baseUrl}${path}?${params.toString()}`;
};

const parseApiResponse = async (response: Response): Promise<unknown> => {
  const text = await response.text();
  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
};

const getErrorMessage = (data: unknown, fallback: string): string => {
  if (!isRecord(data)) return fallback;

  for (const candidate of [data.error, data.message, data.details]) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    if (isRecord(candidate) && typeof candidate.message === 'string' && candidate.message.trim()) {
      return candidate.message.trim();
    }
  }

  return fallback;
};

const readFiniteNumber = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number'
    ? value
    : (typeof value === 'string' && value.trim() ? Number(value) : Number.NaN);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const readOptionalFiniteNumber = (value: unknown): number | undefined => {
  const parsed = readFiniteNumber(value, Number.NaN);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const readNullableFiniteNumber = (value: unknown): number | null => {
  const parsed = readOptionalFiniteNumber(value);
  return parsed === undefined ? null : parsed;
};

const readCount = (value: unknown): number =>
  Math.max(0, Math.trunc(readFiniteNumber(value, 0)));

const normalizeSummary = (value: unknown): PerformanceSummary => {
  const data = isRecord(value) ? value : {};
  const settledTrips = readCount(data.settledTrips);
  const distanceTrips = readCount(data.distanceTrips);
  const ratedTrips = readCount(data.ratedTrips);
  const totalDistanceKm = Math.max(0, readFiniteNumber(data.totalDistanceKm, 0));
  const rawRating = ratedTrips > 0 ? readNullableFiniteNumber(data.averageRating) : null;

  return {
    currency: typeof data.currency === 'string' && data.currency.trim()
      ? data.currency.trim().toUpperCase()
      : 'MXN',
    netEarningsCents: readFiniteNumber(data.netEarningsCents, 0),
    completedTrips: readCount(data.completedTrips),
    settledTrips,
    averageNetPerSettledTripCents: settledTrips > 0
      ? readNullableFiniteNumber(data.averageNetPerSettledTripCents)
      : null,
    totalDistanceKm,
    distanceTrips,
    netPerKmCents: distanceTrips > 0 && totalDistanceKm > 0
      ? readNullableFiniteNumber(data.netPerKmCents)
      : null,
    averageRating: rawRating !== null && rawRating >= 1 && rawRating <= 5 ? rawRating : null,
    ratedTrips,
  };
};

const normalizeTrip = (value: unknown): PerformanceTrip | null => {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim()) return null;

  const rawFinancial = isRecord(value.financial) ? value.financial : {};
  const financial: PerformanceTripFinancial = {
    status: rawFinancial.status === 'SETTLED' ? 'SETTLED' : 'MISSING',
  };
  const grossCents = readOptionalFiniteNumber(rawFinancial.grossCents);
  const platformFeeCents = readOptionalFiniteNumber(rawFinancial.platformFeeCents);
  const netCents = readOptionalFiniteNumber(rawFinancial.netCents);
  if (grossCents !== undefined) financial.grossCents = grossCents;
  if (platformFeeCents !== undefined) financial.platformFeeCents = platformFeeCents;
  if (netCents !== undefined) financial.netCents = netCents;

  return { ...value, id: value.id.trim(), financial } as unknown as PerformanceTrip;
};

const requestPerformance = async (
  path: string,
  params: URLSearchParams,
  signal: AbortSignal | undefined,
  fallbackError: string,
): Promise<unknown> => {
  const token = await getAuthBearerToken();
  if (!token) {
    throw new PerformanceServiceError(
      'No hay una sesión activa para consultar tu rendimiento.',
      'AUTH_TOKEN_MISSING',
    );
  }

  const response = await fetch(buildEndpoint(path, params), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    signal,
  });
  const data = await parseApiResponse(response);

  if (!response.ok) {
    throw new PerformanceServiceError(
      getErrorMessage(data, fallbackError),
      'PERFORMANCE_HTTP_ERROR',
      response.status,
    );
  }

  return data;
};

export const fetchPerformanceSummary = async ({
  fromDate,
  toDate,
  signal,
}: PerformanceRangeRequest): Promise<PerformanceSummary> => {
  const params = new URLSearchParams();
  params.append('fromDate', fromDate);
  params.append('toDate', toDate);
  const response = await requestPerformance(
    '/wallet/performance/summary',
    params,
    signal,
    'No se pudo consultar el resumen de rendimiento.',
  );
  const summary = isRecord(response) && isRecord(response.summary) ? response.summary : response;
  return normalizeSummary(summary);
};

export const fetchPerformanceTripsPage = async ({
  fromDate,
  toDate,
  nextToken,
  signal,
}: PerformanceTripsRequest): Promise<PerformanceTripPage> => {
  const params = new URLSearchParams();
  params.append('fromDate', fromDate);
  params.append('toDate', toDate);
  params.append('limit', String(PERFORMANCE_PAGE_SIZE));
  params.append('includeFinancial', 'true');
  if (nextToken) params.append('nextToken', nextToken);

  const response = await requestPerformance(
    '/wallet/trips',
    params,
    signal,
    'No se pudo consultar el historial de viajes.',
  );
  const data = isRecord(response) ? response : {};
  const items = Array.isArray(data.items)
    ? data.items.map(normalizeTrip).filter((item): item is PerformanceTrip => item !== null)
    : [];
  const parsedNextToken = typeof data.nextToken === 'string' && data.nextToken
    ? data.nextToken
    : null;

  return {
    items,
    nextToken: parsedNextToken,
    hasMore: Boolean(parsedNextToken && (data.hasMore ?? true)),
  };
};
