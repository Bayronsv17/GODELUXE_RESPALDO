/**
 * useCars — Hook de dominio para la lista de vehículos en tiempo real.
 *
 * architecture.md: Hooks separados de UI. Servicios aislados.
 *   Acceso REST delegado a nearbyDriversService.
 *
 * Reemplaza el mock y la suscripción AppSync para el mapa de inicio.
 *
 * Polling:
 *  - Consulta GET /drivers/nearby cada 15 segundos.
 *  - Usa la ubicación actual del usuario como centro de búsqueda.
 *  - Radio: 5 km. nearbyDriversService descarta cualquier conductor
 *    que el backend devuelva fuera de ese radio (filtro Haversine).
 *  - Mantiene los últimos coches válidos si hay un error transitorio de red.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchNearbyDrivers } from '../services/nearbyDriversService';
import type { NearbyDriverMapCar } from '../services/nearbyDriversService';

const POLL_INTERVAL_MS = 15_000;
const SEARCH_RADIUS_KM = 5;

interface UserRegion {
  latitude: number;
  longitude: number;
}

interface UseCarsResult {
  cars: NearbyDriverMapCar[];
  isLoading: boolean;
  error: string | null;
}

export const useCars = (userLocation: UserRegion | null): UseCarsResult => {
  const [cars, setCars] = useState<NearbyDriverMapCar[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const hasResolvedInitialFetchRef = useRef(false);
  const isFetchingRef = useRef(false);

  const loadCars = useCallback(async (signal?: AbortSignal) => {
    if (!userLocation) {
      setCars([]);
      setError(null);
      setIsLoading(false);
      hasResolvedInitialFetchRef.current = false;
      return;
    }

    if (isFetchingRef.current) return;

    isFetchingRef.current = true;
    if (!hasResolvedInitialFetchRef.current) {
      setIsLoading(true);
    }

    try {
      const nearbyCars = await fetchNearbyDrivers({
        latitude: userLocation.latitude,
        longitude: userLocation.longitude,
        radiusKm: SEARCH_RADIUS_KM,
        signal,
      });

      if (signal?.aborted) return;

      setCars(nearbyCars);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;

      const message = err instanceof Error ? err.message : 'Error al consultar conductores cercanos';
      setError(message);
    } finally {
      if (!signal?.aborted) {
        hasResolvedInitialFetchRef.current = true;
        setIsLoading(false);
      }
      isFetchingRef.current = false;
    }
  }, [userLocation]);

  useEffect(() => {
    const abortController = new AbortController();
    let intervalId: ReturnType<typeof setInterval> | null = null;

    loadCars(abortController.signal).catch(() => undefined);

    if (userLocation) {
      intervalId = setInterval(() => {
        loadCars().catch(() => undefined);
      }, POLL_INTERVAL_MS);
    }

    return () => {
      abortController.abort();
      if (intervalId) clearInterval(intervalId);
    };
  }, [loadCars, userLocation]);

  return { cars, isLoading, error };
};
