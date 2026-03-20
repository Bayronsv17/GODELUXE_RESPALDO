/**
 * useCars — Hook de dominio para la lista de vehículos en tiempo real.
 *
 * architecture.md: Hooks separados de UI. Servicios aislados.
 *   Acceso a AppSync delegado a amplifyDataService.
 *
 * Reemplaza: useRealTimeCars (WebSocket) + generateNearbyCars (mock).
 *
 * Suscripción:
 *  - Usa AppSync `observeQuery` vía subscribeToCars().
 *  - Se suscribe al montar y cancela la suscripción al desmontar (cleanup).
 *  - isLoading arranca en true hasta recibir el primer snapshot.
 */
import { useState, useEffect, useCallback } from 'react';
import { subscribeToCars } from '../services/amplifyDataService';
import type { Car } from '../services/amplifyDataService';

interface UseCarsResult {
  cars: Car[];
  isLoading: boolean;
  error: string | null;
}

export const useCars = (): UseCarsResult => {
  const [cars, setCars] = useState<Car[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const handleSnapshot = useCallback((updatedCars: Car[]) => {
    setCars(updatedCars);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    setIsLoading(true);
    setError(null);

    let subscription: ReturnType<typeof subscribeToCars> | null = null;

    try {
      subscription = subscribeToCars(handleSnapshot);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al suscribirse a Cars';
      setError(message);
      setIsLoading(false);
    }

    return () => {
      subscription?.unsubscribe();
    };
  }, [handleSnapshot]);

  return { cars, isLoading, error };
};
