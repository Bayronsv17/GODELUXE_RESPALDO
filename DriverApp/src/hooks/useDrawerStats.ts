import { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchCompletedOrders } from '../services/amplifyDataService';

const DRAWER_STATS_CACHE_VERSION = 'v2';

export interface DrawerStats {
  rating: string;
  completed: number;
  totalHistory: number;
  ratedTrips: number;
}

const buildCacheKey = (userId?: string, carId?: string | null) =>
  `drawer_stats_${DRAWER_STATS_CACHE_VERSION}_${userId ?? 'unknown'}_${carId ?? 'no-car'}`;

const resolveStats = async (carId: string): Promise<DrawerStats> => {
  const completedOrders = await fetchCompletedOrders(carId);
  const ratedOrders = completedOrders.filter(o => o.providerRating != null && o.providerRating > 0);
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
    const stats = await resolveStats(carId);
    await AsyncStorage.setItem(buildCacheKey(userId, carId), JSON.stringify(stats));
  } catch {
    // Best-effort cache warmup.
  }
};

export function useDrawerStats(isOpen: boolean, userId?: string, carId?: string | null) {
  const [stats, setStats] = useState<DrawerStats | null>(null);
  const [hasError, setHasError] = useState(false);
  const lastRefreshRef = useRef(0);

  useEffect(() => {
    if (!isOpen || !userId) return;
    let isMounted = true;
    const cacheKey = buildCacheKey(userId, carId);

    const load = async () => {
      try {
        const cached = await AsyncStorage.getItem(cacheKey);
        if (cached && isMounted) {
          setStats(JSON.parse(cached));
        }
      } catch {
        // Cache miss or parse error should not block drawer render.
      }

      const now = Date.now();
      if (!carId) {
        if (isMounted) {
          setStats((prev) => prev ?? { rating: '--', completed: 0, totalHistory: 0, ratedTrips: 0 });
        }
        return;
      }

      if (now - lastRefreshRef.current < 120000 && lastRefreshRef.current > 0) return;

      try {
        const freshStats = await resolveStats(carId);
        await AsyncStorage.setItem(cacheKey, JSON.stringify(freshStats));
        if (isMounted) {
          setStats(freshStats);
          setHasError(false);
          lastRefreshRef.current = Date.now();
        }
      } catch {
        if (isMounted) {
          setStats((prev) => prev ?? { rating: '--', completed: 0, totalHistory: 0, ratedTrips: 0 });
          setHasError(false);
        }
      }
    };

    void load();

    return () => {
      isMounted = false;
    };
  }, [carId, isOpen, userId]);

  return { stats, hasError };
}
