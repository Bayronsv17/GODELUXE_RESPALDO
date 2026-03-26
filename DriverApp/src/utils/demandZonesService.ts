/**
 * demandZonesService.ts
 *
 * Estrategia de costo CERO:
 *  1. Primero intenta leer el caché local (AsyncStorage) si tiene < TTL segundos.
 *  2. Si el caché está vencido, descarga el JSON de S3/CloudFront (configurar DEMAND_ZONES_URL).
 *  3. Si la red falla, usa el JSON estático bundleado como fallback.
 *
 * Esto hace que 99% de las lecturas sean locales → 0 requests al servidor.
 * El archivo JSON pesa ~3KB y se renueva cada 5 minutos por la Lambda scheduler.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

// URL de CloudFront donde la Lambda sube el JSON cada 5 min.
// Cambiar por la URL real de CloudFront cuando se configure la Lambda.
const DEMAND_ZONES_URL = 'https://your-cloudfront.net/demand_zones.json';

const CACHE_KEY = '@godeluxe_demand_zones';
const CACHE_TIMESTAMP_KEY = '@godeluxe_demand_zones_ts';

export type DemandLevel = 'low' | 'medium' | 'high';

export interface DemandZoneCoord {
  latitude: number;
  longitude: number;
}

export interface DemandZone {
  id: string;
  city: string;
  label: string;
  level: DemandLevel;
  coordinates: DemandZoneCoord[];
}

export interface DemandZonesData {
  version: number;
  updated_at: string;
  ttl_seconds: number;
  zones: DemandZone[];
}

// Colores por nivel de demanda (RGBA para Polygon fill)
export const DEMAND_COLORS: Record<DemandLevel, { fill: string; stroke: string }> = {
  low:    { fill: 'rgba(34,197,94,0.12)',  stroke: 'rgba(34,197,94,0.5)'  },
  medium: { fill: 'rgba(234,179,8,0.15)',  stroke: 'rgba(234,179,8,0.6)'  },
  high:   { fill: 'rgba(239,68,68,0.18)',  stroke: 'rgba(239,68,68,0.65)' },
};

/**
 * Obtiene las zonas de demanda con caché local.
 * Si el caché es válido, no se hace ninguna petición de red.
 */
export async function getDemandZones(userCity?: string): Promise<DemandZone[]> {
  try {
    // 1. Verificar caché local
    const [cachedData, cachedTs] = await Promise.all([
      AsyncStorage.getItem(CACHE_KEY),
      AsyncStorage.getItem(CACHE_TIMESTAMP_KEY),
    ]);

    if (cachedData && cachedTs) {
      const parsed: DemandZonesData = JSON.parse(cachedData);
      const ageSeconds = (Date.now() - parseInt(cachedTs, 10)) / 1000;

      if (ageSeconds < (parsed.ttl_seconds ?? 300)) {
        // Caché válido → retornar sin hacer ningún request
        return filterByCity(parsed.zones, userCity);
      }
    }

    // 2. Descargar desde CloudFront (archivo estático, extremadamente barato)
    const response = await fetch(DEMAND_ZONES_URL, {
      headers: { 'Cache-Control': 'no-cache' },
    });

    if (response.ok) {
      const data: DemandZonesData = await response.json();
      // Guardar en caché local
      await Promise.all([
        AsyncStorage.setItem(CACHE_KEY, JSON.stringify(data)),
        AsyncStorage.setItem(CACHE_TIMESTAMP_KEY, Date.now().toString()),
      ]);
      return filterByCity(data.zones, userCity);
    }
  } catch {
    // Red no disponible o URL no configurada → fallback silencioso
  }

  // 3. Fallback: usar JSON bundleado en la app
  try {
    const bundled: DemandZonesData = require('../data/demandZones.json');
    return filterByCity(bundled.zones, userCity);
  } catch {
    return [];
  }
}

/**
 * Filtra zonas por ciudad del conductor (case-insensitive, partial match).
 * Si no hay ciudad registrada, devuelve todas las zonas.
 */
function filterByCity(zones: DemandZone[], city?: string): DemandZone[] {
  if (!city) return zones;
  const lower = city.toLowerCase();
  return zones.filter(z => z.city.toLowerCase().includes(lower));
}
