import { canonicalFinancial } from '../utils/tripFinancial';
import { DriverApiError, listDriverTripHistory } from './driverApiService';
import type { Order } from '../types/order';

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

const toFinite = (value: unknown): number | undefined => {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : undefined;
};

const normalizeTrip = (order: Order): PerformanceTrip => {
  return { ...order, financial: canonicalFinancial(order) };
};

const mapError = (error: unknown, fallback: string): PerformanceServiceError => {
  if (error instanceof PerformanceServiceError) return error;
  if (error instanceof DriverApiError) {
    return new PerformanceServiceError(error.message, error.code, error.status);
  }
  return new PerformanceServiceError(error instanceof Error ? error.message : fallback, 'PERFORMANCE_ERROR');
};

export const fetchPerformanceTripsPage = async ({
  fromDate,
  toDate,
  nextToken,
  signal,
}: PerformanceTripsRequest): Promise<PerformanceTripPage> => {
  try {
    const page = await listDriverTripHistory({
      limit: PERFORMANCE_PAGE_SIZE,
      nextToken,
      fromDate,
      signal,
    });
    const items = page.items
      .filter(order => {
        const created = order.createdAt ? Date.parse(order.createdAt) : NaN;
        const from = Date.parse(fromDate);
        const to = Date.parse(toDate);
        return !Number.isFinite(created) || (created >= from && created <= to);
      })
      .map(normalizeTrip);
    return { items, nextToken: page.nextToken, hasMore: Boolean(page.nextToken) };
  } catch (error) {
    throw mapError(error, 'No se pudo consultar el historial de viajes.');
  }
};

export const fetchPerformanceSummary = async ({
  fromDate,
  toDate,
  signal,
}: PerformanceRangeRequest): Promise<PerformanceSummary> => {
  try {
    const orders: PerformanceTrip[] = [];
    let nextToken: string | null = null;
    // Summary reads are bounded by the server page size and stop at the
    // backend cursor. No client-side mutation or payment calculation occurs.
    for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
      const page = await fetchPerformanceTripsPage({ fromDate, toDate, nextToken, signal });
      orders.push(...page.items);
      if (!page.nextToken) break;
      nextToken = page.nextToken;
    }

    const completed = orders.filter(order => order.status === 'COMPLETED');
    const settled = completed.filter(order => order.financial.status === 'SETTLED');
    const netEarningsCents = settled.reduce((sum, order) => sum + (order.financial.netCents ?? 0), 0);
    const distanceValues = completed
      .map(order => toFinite(order.distance))
      .filter((value): value is number => value !== undefined && value >= 0);
    const rated = completed
      .map(order => toFinite(order.providerRating))
      .filter((value): value is number => value !== undefined && value >= 1 && value <= 5);
    const totalDistanceKm = distanceValues.reduce((sum, value) => sum + value, 0);
    const currency = completed.find(order => order.currency)?.currency?.toUpperCase() ?? 'MXN';

    return {
      currency,
      netEarningsCents,
      completedTrips: completed.length,
      settledTrips: settled.length,
      averageNetPerSettledTripCents: settled.length ? Math.round(netEarningsCents / settled.length) : null,
      totalDistanceKm,
      distanceTrips: distanceValues.length,
      netPerKmCents: totalDistanceKm > 0 ? Math.round(netEarningsCents / totalDistanceKm) : null,
      averageRating: rated.length ? rated.reduce((sum, value) => sum + value, 0) / rated.length : null,
      ratedTrips: rated.length,
    };
  } catch (error) {
    throw mapError(error, 'No se pudo consultar el resumen de rendimiento.');
  }
};
