/**
 * TripInsightsProvider — Contexto global que carga insights y los comparte.
 * Usa caché en módulo (5 min TTL) y limita la carga a 3 páginas (150 viajes).
 * Escucha refreshToken para recargar.
 */
import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { TripInsights } from '../hooks/useTripInsights';
import { listAllUserOrders } from '../services/amplifyDataService';
import { useRefreshStore } from '../store/useRefreshStore';

const EMPTY_INSIGHTS: TripInsights = {
  totalTrips: 0,
  completedTrips: 0,
  inProgressTrips: 0,
  ratedTrips: 0,
  averageRating: null,
  totalTips: 0,
};

const INSIGHTS_CACHE_TTL_MS = 45 * 1000;
const MAX_PAGES = 6;

interface CachedValue {
  insights: TripInsights;
  timestamp: number;
}

let cachedInsights: CachedValue | null = null;

const computeInsights = (orders: { status?: string | null; passengerRating?: number | null; tipAmount?: number | null }[]): TripInsights => {
  const completedTrips = orders.filter((o) => o.status === 'COMPLETED').length;
  const inProgressTrips = orders.filter(
    (o) => o.status === 'PENDING' || o.status === 'ACCEPTED',
  ).length;
  const ratedOrders = orders.filter((o) => o.passengerRating != null);
  const ratingTotal = ratedOrders.reduce((sum, o) => sum + (o.passengerRating ?? 0), 0);

  const totalTips = orders
    .filter((o) => o.status === 'COMPLETED' && typeof o.tipAmount === 'number')
    .reduce((sum, o) => sum + (o.tipAmount ?? 0), 0);

  return {
    totalTrips: orders.length,
    completedTrips,
    inProgressTrips,
    ratedTrips: ratedOrders.length,
    averageRating: ratedOrders.length > 0 ? ratingTotal / ratedOrders.length : null,
    totalTips,
  };
};

interface TripInsightsContextValue {
  insights: TripInsights;
  isLoading: boolean;
  errorMessage: string | null;
}

const TripInsightsContext = createContext<TripInsightsContextValue | null>(null);

export const TripInsightsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [insights, setInsights] = useState<TripInsights>(EMPTY_INSIGHTS);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const refreshToken = useRefreshStore((s) => s.refreshToken);

  useEffect(() => {
    let cancelled = false;

    if (
      cachedInsights
      && Date.now() - cachedInsights.timestamp < INSIGHTS_CACHE_TTL_MS
      && refreshToken === 0
    ) {
      setInsights(cachedInsights.insights);
      return;
    }

    const load = async () => {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const orders = await listAllUserOrders({ maxPages: MAX_PAGES });
        if (cancelled) return;

        const newInsights = computeInsights(orders);
        cachedInsights = { insights: newInsights, timestamp: Date.now() };
        if (!cancelled) setInsights(newInsights);
      } catch (err) {
        if (!cancelled) {
          setInsights(EMPTY_INSIGHTS);
          setErrorMessage('No pudimos cargar tu resumen de viajes.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    load();

    return () => { cancelled = true; };
  }, [refreshToken]);

  return (
    <TripInsightsContext.Provider value={{ insights, isLoading, errorMessage }}>
      {children}
    </TripInsightsContext.Provider>
  );
};

export const useTripInsightsContext = () => {
  const context = useContext(TripInsightsContext);
  if (!context) {
    throw new Error('useTripInsightsContext debe usarse dentro de TripInsightsProvider');
  }
  return context;
};
