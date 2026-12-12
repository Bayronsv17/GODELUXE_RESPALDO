import { NEARBY_DRIVERS_API_URL } from '../config/env';

const DEFAULT_RADIUS_KM = 10;
const DEFAULT_TIMEOUT_MS = 8_000;

export type NearbyDriverCarType =
  | 'Go Taxi'
  | 'Go Select'
  | 'Go Deluxe'
  | 'Go Crew'
  | 'Go Moto'
  | 'Go Green';

export interface NearbyDriverMapCar {
  id: string;
  latitude: number;
  longitude: number;
  heading: number;
  type: NearbyDriverCarType;
  driverName: string;
  rating: number | null;
  vehicleModel: string | null;
  vehicleColor: string | null;
  licensePlate: string | null;
}

export interface FetchNearbyDriversParams {
  latitude: number;
  longitude: number;
  radiusKm?: number;
  endpoint?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

interface NearbyDriversApiResponse {
  success: boolean;
  drivers: unknown[];
  total?: number;
  error?: string;
  debug?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

const isFiniteNumber = (value: unknown): value is number => {
  return typeof value === 'number' && Number.isFinite(value);
};

const ensureValidParams = ({
  latitude,
  longitude,
  radiusKm = DEFAULT_RADIUS_KM,
}: FetchNearbyDriversParams): void => {
  if (!isFiniteNumber(latitude) || latitude < -90 || latitude > 90) {
    throw new Error('fetchNearbyDrivers: latitude fuera de rango');
  }

  if (!isFiniteNumber(longitude) || longitude < -180 || longitude > 180) {
    throw new Error('fetchNearbyDrivers: longitude fuera de rango');
  }

  if (!isFiniteNumber(radiusKm) || radiusKm <= 0) {
    throw new Error('fetchNearbyDrivers: radiusKm debe ser mayor a 0');
  }
};

const parseJsonBody = async (response: Response): Promise<NearbyDriversApiResponse> => {
  const rawBody = await response.text();

  if (!rawBody.trim()) {
    throw new Error('fetchNearbyDrivers: respuesta vacía del servidor');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new Error('fetchNearbyDrivers: respuesta JSON inválida');
  }

  if (!isRecord(parsed) || typeof parsed.success !== 'boolean' || !Array.isArray(parsed.drivers)) {
    throw new Error('fetchNearbyDrivers: contrato de respuesta inválido');
  }

  return parsed as NearbyDriversApiResponse;
};

const inferCarType = (vehicleModel: string | null): NearbyDriverCarType => {
  const normalized = vehicleModel?.toLowerCase() ?? '';

  if (/moto|motorcycle|bike/.test(normalized)) return 'Go Moto';
  if (/green|hybrid|electric|ev/.test(normalized)) return 'Go Green';
  if (/xl|van|suv|crew/.test(normalized)) return 'Go Crew';
  if (/black|premium|deluxe|executive|sedan/.test(normalized)) return 'Go Deluxe';
  if (/comfort|select/.test(normalized)) return 'Go Select';
  return 'Go Taxi';
};

const EARTH_RADIUS_KM = 6371;

/**
 * Distancia Haversine en km entre dos coordenadas.
 * Se usa para garantizar que solo se muestren conductores realmente
 * dentro del radio solicitado (aunque el backend devuelva más).
 */
const distanceKm = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const mapDriverToCar = (driver: unknown): NearbyDriverMapCar | null => {
  if (!isRecord(driver) || typeof driver.id !== 'string' || !driver.id.trim()) {
    return null;
  }

  const lat = isFiniteNumber(driver.lat)
    ? driver.lat
    : isRecord(driver.ubicacion) && isFiniteNumber(driver.ubicacion.lat)
      ? driver.ubicacion.lat
      : null;

  const lng = isFiniteNumber(driver.lng)
    ? driver.lng
    : isRecord(driver.ubicacion) && isFiniteNumber(driver.ubicacion.lng)
      ? driver.ubicacion.lng
      : null;

  if (!isFiniteNumber(lat) || !isFiniteNumber(lng)) {
    return null;
  }

  const vehicle = isRecord(driver.vehicle)
    ? driver.vehicle
    : isRecord(driver.vehiculo)
      ? driver.vehiculo
      : null;

  const vehicleModel = vehicle && typeof vehicle.model === 'string'
    ? vehicle.model
    : vehicle && typeof vehicle.modelo === 'string'
      ? vehicle.modelo
      : null;

  const vehicleColor = vehicle && typeof vehicle.color === 'string' ? vehicle.color : null;
  const licensePlate = vehicle && typeof vehicle.plate === 'string'
    ? vehicle.plate
    : vehicle && typeof vehicle.placas === 'string'
      ? vehicle.placas
      : null;

  return {
    id: driver.id,
    latitude: lat,
    longitude: lng,
    heading: 0,
    type: inferCarType(vehicleModel),
    driverName:
      (typeof driver.name === 'string' && driver.name) ||
      (typeof driver.nombre === 'string' && driver.nombre) ||
      driver.id,
    rating: isFiniteNumber(driver.rating) ? driver.rating : null,
    vehicleModel,
    vehicleColor,
    licensePlate,
  };
};

export const fetchNearbyDrivers = async (
  params: FetchNearbyDriversParams,
): Promise<NearbyDriverMapCar[]> => {
  ensureValidParams(params);

  const endpoint =
    params.endpoint?.trim() ||
    NEARBY_DRIVERS_API_URL?.trim();

  if (!endpoint) {
    throw new Error('fetchNearbyDrivers: NEARBY_DRIVERS_API_URL no está configurado');
  }
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const abortController = new AbortController();
  const relayAbort = () => abortController.abort();
  const timeoutId = setTimeout(() => abortController.abort(), timeoutMs);

  params.signal?.addEventListener('abort', relayAbort);

  try {
    const url = new URL(endpoint);
    url.searchParams.set('lat', String(params.latitude));
    url.searchParams.set('lng', String(params.longitude));
    url.searchParams.set('radius', String(params.radiusKm ?? DEFAULT_RADIUS_KM));

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: abortController.signal,
    });

    const data = await parseJsonBody(response);
    if (!response.ok || !data.success) {
      const detail = [data.error, data.debug].filter(Boolean).join(' · ');
      throw new Error(detail || `fetchNearbyDrivers: error HTTP ${response.status}`);
    }

    const radiusKm = params.radiusKm ?? DEFAULT_RADIUS_KM;

    return data.drivers
      .map(mapDriverToCar)
      .filter((car): car is NearbyDriverMapCar => car !== null)
      .filter(
        (car) =>
          distanceKm(params.latitude, params.longitude, car.latitude, car.longitude) <=
          radiusKm,
      );
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('fetchNearbyDrivers: timeout al consultar conductores cercanos');
    }

    throw error instanceof Error
      ? error
      : new Error('fetchNearbyDrivers: error desconocido');
  } finally {
    clearTimeout(timeoutId);
    params.signal?.removeEventListener('abort', relayAbort);
  }
};

export default fetchNearbyDrivers;