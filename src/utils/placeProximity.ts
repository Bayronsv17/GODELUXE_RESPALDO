/**
 * placeProximity — algoritmo de búsqueda por cercanía según la ciudad actual.
 *
 * Problema: el autocomplete de Places se llamaba solo con `input`, así que
 * Google rankeaba global y sugería lugares de otras ciudades.
 *
 * Estrategia (bias, nunca restricción — "Buscar en otra ciudad" sigue libre):
 *   1. Ancla = origen ya elegido ?? GPS actual ?? null.
 *   2. Si hay ancla → se envía `locationBias` (círculo 30 km) + `origin`
 *      en el body de places:autocomplete, y la caché se particiona por
 *      celda del ancla para no mezclar ciudades.
 *   3. Los recientes locales se reordenan: cercanos (<= 50 km) primero por
 *      distancia (haversine), el resto conserva su orden por recencia.
 *   4. Sin ancla (sin GPS ni origen) → comportamiento global anterior.
 */

export interface ProximityAnchor {
  latitude: number;
  longitude: number;
}

export interface CoordsLike {
  latitude: number;
  longitude: number;
}

/** Radio del círculo de bias enviado a Places (~ una ciudad grande). */
export const SEARCH_BIAS_RADIUS_M = 30000;

/** Distancia máxima para considerar un reciente como "cercano". */
export const NEARBY_RECENT_KM = 50;

/** Precisión de la celda de caché del ancla (~1.1 km por decimal 2). */
const ANCHOR_CELL_DECIMALS = 2;

export const isValidAnchor = (value: unknown): value is ProximityAnchor => {
  if (!value || typeof value !== 'object') return false;
  const { latitude, longitude } = value as Partial<ProximityAnchor>;
  return (
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    typeof longitude === 'number' &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
};

/**
 * Resuelve el ancla de búsqueda por prioridad:
 * origen elegido → GPS actual → null (búsqueda global).
 */
export const resolveSearchAnchor = (
  ...candidates: Array<ProximityAnchor | CoordsLike | null | undefined>
): ProximityAnchor | null => {
  for (const candidate of candidates) {
    if (isValidAnchor(candidate)) {
      return { latitude: candidate.latitude, longitude: candidate.longitude };
    }
  }
  return null;
};

/** Celda redondeada del ancla para particionar la caché por ciudad/zona. */
export const anchorCellKey = (anchor: ProximityAnchor | null): string => {
  if (!isValidAnchor(anchor)) return 'global';
  return `${anchor.latitude.toFixed(ANCHOR_CELL_DECIMALS)},${anchor.longitude.toFixed(ANCHOR_CELL_DECIMALS)}`;
};

export interface LocationBias {
  circle: {
    center: { latitude: number; longitude: number };
    radius: number;
  };
}

/** Círculo de bias para places:autocomplete. Null si no hay ancla. */
export const buildLocationBias = (
  anchor: ProximityAnchor | null,
  radiusM: number = SEARCH_BIAS_RADIUS_M,
): LocationBias | null => {
  if (!isValidAnchor(anchor)) return null;
  return {
    circle: {
      center: { latitude: anchor.latitude, longitude: anchor.longitude },
      radius: radiusM,
    },
  };
};

export interface AutocompleteBodyOptions {
  sessionToken: string;
  anchor?: ProximityAnchor | null;
  languageCode?: string;
  regionCode?: string;
}

/** Body de places:autocomplete con bias por ciudad cuando hay ancla.
 * Sin includedPrimaryTypes: devuelve direcciones + negocios (restaurantes,
 * tiendas, casas de empeño, etc). Filtrarlo solo a street_address/route/
 * locality ocultaba los lugares populares. */
export const buildAutocompleteBody = (
  input: string,
  options: AutocompleteBodyOptions,
): Record<string, unknown> => {
  const { sessionToken, anchor = null, languageCode = 'es', regionCode = 'MX' } = options;
  const bias = buildLocationBias(anchor);
  return {
    input,
    languageCode,
    regionCode,
    sessionToken,
    includeQueryPredictions: true,
    ...(bias
      ? {
          locationBias: bias,
          origin: { latitude: (anchor as ProximityAnchor).latitude, longitude: (anchor as ProximityAnchor).longitude },
        }
      : {}),
  };
};

export const haversineKm = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const distanceToAnchor = (
  anchor: ProximityAnchor,
  coords: { latitude?: number; longitude?: number } | null | undefined,
): number | null => {
  if (
    !coords ||
    typeof coords.latitude !== 'number' ||
    typeof coords.longitude !== 'number' ||
    !Number.isFinite(coords.latitude) ||
    !Number.isFinite(coords.longitude)
  ) {
    return null;
  }
  return haversineKm(anchor.latitude, anchor.longitude, coords.latitude, coords.longitude);
};

/**
 * Reordena recientes: cercanos (<= maxNearbyKm del ancla) primero por
 * distancia; el resto conserva su orden original (recencia). Sin ancla
 * válida devuelve la lista intacta.
 */
export const rankRecentsByProximity = <T>(
  items: T[],
  anchor: ProximityAnchor | null,
  getCoords: (item: T) => { latitude?: number; longitude?: number } | null | undefined,
  maxNearbyKm: number = NEARBY_RECENT_KM,
): T[] => {
  if (!isValidAnchor(anchor) || !Array.isArray(items) || items.length < 2) return items;
  const validAnchor = anchor as ProximityAnchor;
  const nearby: Array<{ item: T; distance: number; index: number }> = [];
  const rest: Array<{ item: T; index: number }> = [];
  items.forEach((item, index) => {
    const distance = distanceToAnchor(validAnchor, getCoords(item));
    if (distance != null && distance <= maxNearbyKm) {
      nearby.push({ item, distance, index });
    } else {
      rest.push({ item, index });
    }
  });
  if (!nearby.length) return items;
  nearby.sort((a, b) => a.distance - b.distance || a.index - b.index);
  return [...nearby.map((entry) => entry.item), ...rest.map((entry) => entry.item)];
};
