import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { listDriverTripHistory } from '../services/driverApiService';
import type { Order } from '../types';

const DRAWER_STATS_CACHE_VERSION = 'v3';

export interface DrawerStats {
  rating: string;
  completed: number;
  totalHistory: number;
  ratedTrips: number;
}

const buildCacheKey = (userId?: string, carId?: string | null) =>
  `drawer_stats_${DRAWER_STATS_CACHE_VERSION}_${userId ?? 'unknown'}_${carId ?? 'no-car'}`;

const resolveStats = async (signal?: AbortSignal): Promise<DrawerStats> => {
  const completedById = new Map<string, Order>();
  let nextToken: string | null = null;
  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    const page = await listDriverTripHistory({ limit: 50, nextToken, signal });
    for (const order of page.items) {
      if (order.status === 'COMPLETED') completedById.set(order.id, order);
    }
    if (!page.nextToken) {
      nextToken = null;
      break;
    }
    nextToken = page.nextToken;
  }
  if (nextToken) throw new Error('DRIVER_HISTORY_PAGE_LIMIT_EXCEEDED');
  const completedOrders = Array.from(completedById.values());
  const ratedOrders = completedOrders.filter(o => Number.isInteger(o.providerRating) && o.providerRating! >= 1 && o.providerRating! <= 5);
  const avgRating = ratedOrders.length > 0
    ? ratedOrders.reduce((acc, curr) => acc + (curr.providerRating || 0), 0) / ratedOrders.length
    : null;

  return {
    rating: avgRating !== null ? avgRating.toFixed(1) : '--',
    completed: completedOrders.length,
    totalHistory: completedOrders.length,
    ratedTrips: ratedOrders.length,
  };
};

export const prewarmDrawerStats = async (userId: string, carId: string): Promise<void> => {
  try {
    const stats = await resolveStats();
    await AsyncStorage.setItem(buildCacheKey(userId, carId), JSON.stringify(stats));
  } catch {
    // Best-effort cache warmup.
  }
};

export function useDrawerStats(isOpen: boolean, userId?: string, carId?: string | null) {
  const cacheKey = buildCacheKey(userId, carId);
  const [state, setState] = useState<{ key: string; stats: DrawerStats | null; hasError: boolean }>({ key: cacheKey, stats: null, hasError: false });

  useEffect(() => {
    if (!isOpen || !userId) return;
    const controller = new AbortController();
    setState(previous => ({ key: cacheKey, stats: previous.key === cacheKey ? previous.stats : null, hasError: false }));

    const load = async () => {
      try {
        const cached = await AsyncStorage.getItem(cacheKey);
        if (cached && !controller.signal.aborted) {
          const parsed = JSON.parse(cached) as DrawerStats;
          if (typeof parsed.rating === 'string' && Number.isInteger(parsed.completed) && parsed.completed >= 0
            && Number.isInteger(parsed.ratedTrips) && parsed.ratedTrips >= 0 && parsed.ratedTrips <= parsed.completed) {
            setState({ key: cacheKey, stats: parsed, hasError: false });
          }
        }
      } catch {
        // Cache miss or parse error should not block drawer render.
      }

      if (controller.signal.aborted) return;
      if (!carId) {
        setState({ key: cacheKey, stats: null, hasError: true });
        return;
      }

      try {
        const freshStats = await resolveStats(controller.signal);
        if (controller.signal.aborted) return;
        setState({ key: cacheKey, stats: freshStats, hasError: false });
        // A cache write failure must not discard the successful server read.
        await AsyncStorage.setItem(cacheKey, JSON.stringify(freshStats)).catch(() => undefined);
      } catch {
        if (!controller.signal.aborted) {
          setState(previous => ({ key: cacheKey, stats: previous.key === cacheKey ? previous.stats : null, hasError: true }));
        }
      }
    };

    void load();

    return () => {
      controller.abort();
    };
  }, [cacheKey, carId, isOpen, userId]);

  return state.key === cacheKey ? { stats: state.stats, hasError: state.hasError } : { stats: null, hasError: false };
}
