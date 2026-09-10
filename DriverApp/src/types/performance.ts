import type { Order } from './order';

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
