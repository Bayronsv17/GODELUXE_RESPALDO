/**
 * useRecentTrips — Obtiene los últimos viajes del usuario desde DynamoDB/AppSync
 * y los enriquece con nombres de lugar legibles (reverse geocoding).
 *
 * - La autorización owner en el modelo Order filtra automáticamente por usuario.
 * - Cachea geocodificaciones a nivel de módulo para no repetir llamadas a la API.
 */
import { useEffect, useState } from 'react';
import { listRecentOrders } from '../services/amplifyDataService';
import { reverseGeocode } from '../services/locationService';

// ─── Tipos ────────────────────────────────────────────────────────────────────

export interface TripCoords {
  latitude: number;
  longitude: number;
  displayName: string;
  formattedAddress: string;
}

export interface RecentItem {
  id: string;
  title: string;        // nombre legible del destino
  subtitle: string;     // dirección formateada del destino
  distance: string;     // distancia por ahora vacía (sin user location en este hook)
  originCoords: TripCoords;
  destCoords: TripCoords;
}

// ─── Cache de geocodificaciones ───────────────────────────────────────────────

const geocodeCache = new Map<string, { displayName: string; formattedAddress: string }>();

const geocodeWithCache = async (
  lat: number,
  lng: number,
): Promise<{ displayName: string; formattedAddress: string }> => {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (geocodeCache.has(key)) return geocodeCache.get(key)!;
  const result = await reverseGeocode(lat, lng);
  const value = result ?? {
    displayName: 'Coordenadas',
    formattedAddress: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
  };
  geocodeCache.set(key, value);
  return value;
};

// ─── Hook ─────────────────────────────────────────────────────────────────────

export const useRecentTrips = (limit = 5) => {
  const [recentItems, setRecentItems] = useState<RecentItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      try {
        const orders = await listRecentOrders(limit);
        if (cancelled || !orders.length) return;

    let displayName = 'Coordenadas marcadas';
    let subtitle = `Viaje previo`;

    // Geocodificar origen y destino de todos los viajes en paralelo
    const enriched = await Promise.all(
      orders.map(async (order): Promise<RecentItem> => {
        const [originGeo, destGeo] = await Promise.all([
          geocodeWithCache(order.originLat, order.originLng),
          geocodeWithCache(order.destLat, order.destLng),
        ]);

            return {
              id: order.id,
              title: destGeo.displayName,
              subtitle: destGeo.formattedAddress,
              distance: '',
              originCoords: {
                latitude: order.originLat,
                longitude: order.originLng,
                displayName: originGeo.displayName,
                formattedAddress: originGeo.formattedAddress,
              },
              destCoords: {
                latitude: order.destLat,
                longitude: order.destLng,
                displayName: destGeo.displayName,
                formattedAddress: destGeo.formattedAddress,
              },
            };
          }),
        );

        if (!cancelled) setRecentItems(enriched);
      } catch {
        // Silently fail — la UI cae al estado vacío sin recientes
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    load();
    return () => { cancelled = true; };
  }, [limit]);

  return { recentItems, isLoading };
};
