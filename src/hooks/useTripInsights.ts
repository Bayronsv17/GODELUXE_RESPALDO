import { useCallback, useEffect, useState } from 'react';
import { listRecentOrders } from '../services/amplifyDataService';
import { useRefreshStore } from '../store/useRefreshStore';

export interface TripInsights {
  totalTrips: number;
  completedTrips: number;
  inProgressTrips: number;
  ratedTrips: number;
  averageRating: number | null;
  totalTips: number;
}

const EMPTY_TRIP_INSIGHTS: TripInsights = {
  totalTrips: 0,
  completedTrips: 0,
  inProgressTrips: 0,
  ratedTrips: 0,
  averageRating: null,
  totalTips: 0,
};

export const useTripInsights = (limit = 100) => {
  const [insights, setInsights] = useState<TripInsights>(EMPTY_TRIP_INSIGHTS);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const refreshToken = useRefreshStore((s) => s.refreshToken);

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const orders = await listRecentOrders(limit);
        if (cancelled) return;

        const completedTrips = orders.filter((order) => order.status === 'COMPLETED').length;
        const inProgressTrips = orders.filter(
          (order) => order.status === 'PENDING' || order.status === 'ACCEPTED',
        ).length;
        const ratedOrders = orders.filter(
          (order) => order.passengerRating != null,
        );
        const ratingTotal = ratedOrders.reduce(
          (sum, order) => sum + (order.passengerRating ?? 0),
          0,
        );

        const totalTips = orders
          .filter((order) => order.status === 'COMPLETED' && typeof order.tipAmount === 'number')
          .reduce((sum, order) => sum + (order.tipAmount ?? 0), 0);

        setInsights({
          totalTrips: orders.length,
          completedTrips,
          inProgressTrips,
          ratedTrips: ratedOrders.length,
          averageRating:
            ratedOrders.length > 0 ? ratingTotal / ratedOrders.length : null,
          totalTips,
        });
      } catch {
        if (!cancelled) {
          setInsights(EMPTY_TRIP_INSIGHTS);
          setErrorMessage('No pudimos cargar tu resumen de viajes.');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [limit, reloadToken, refreshToken]);

  return { insights, isLoading, errorMessage, reload };
};