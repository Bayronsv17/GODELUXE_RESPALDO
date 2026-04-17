/**
 * goDeluxeApiService.ts
 *
 * Servicio REST centralizado que conecta la DriverApp con la nueva
 * infraestructura AWS de GoDeluxe:
 *   - Redis (ElastiCache) — posiciones en tiempo real
 *   - PostgreSQL (RDS)   — viajes, conductores, estimaciones
 *
 * Endpoints según documentación oficial:
 *   POST /default/godeluxe-driver-update   → Redis (actualizar posición)
 *   GET  /drivers/nearby                   → Redis GEOSEARCH
 *   GET  /drivers/{driverId}               → RDS drivers_profile
 *   POST /trips/estimate                   → Google Distance Matrix + tarifa
 *   POST /trips                            → RDS trips (crear viaje formal)
 */

import { APP_CONFIG } from '../config/appConfig';
import {
  UpdateLocationPayload,
  UpdateLocationResponse,
  NearbyDriversResponse,
  NearbyDriver,
  DriverDetail,
  TripEstimatePayload,
  TripEstimate,
  CreateTripPayload,
  TripRecord,
} from '../types/restApiTypes';

const { GEO_BASE_URL, MAIN_BASE_URL, TIMEOUT_MS } = APP_CONFIG.REST_API;

// ─── Utilities ───────────────────────────────────────────────────────────────

/**
 * fetch con AbortController para respetar TIMEOUT_MS.
 * No bloquea la UI si la red está caída: el error se captura upstream.
 */
async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    return response;
  } finally {
    clearTimeout(timer);
  }
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

// ─── 1. Reportar posición del conductor → Redis ───────────────────────────────

/**
 * Envía la posición actual del conductor a Redis (ElastiCache).
 * TTL automático de 300 segundos — si no se actualiza en 5 min, se elimina.
 *
 * Frecuencia recomendada: cada 30 segundos mientras esté ONLINE o en viaje.
 * Tolerante a fallos: si falla, NO lanza excepción (non-blocking).
 */
export async function reportDriverLocation(
  driverId: string,
  lat: number,
  lng: number,
): Promise<void> {
  const payload: UpdateLocationPayload = { driverId, lat, lng };
  try {
    const response = await fetchWithTimeout(
      `${GEO_BASE_URL}/default/godeluxe-driver-update`,
      {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify(payload),
      },
    );
    const result: UpdateLocationResponse = await response.json();
    if (!result.success) {
      console.warn('[goDeluxeApi] reportDriverLocation falló:', result);
    }
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      console.warn('[goDeluxeApi] reportDriverLocation timeout — se reintentará en el siguiente ciclo');
    } else {
      console.warn('[goDeluxeApi] reportDriverLocation error de red:', error?.message ?? error);
    }
    // Error silencioso — nunca bloquear el flujo del conductor
  }
}

// ─── 2. Conductores cercanos → Redis GEOSEARCH ───────────────────────────────

/**
 * Obtiene la lista de conductores activos en Redis dentro del radio solicitado.
 * Retorna array vacío en caso de error (safe fallback para el cliente de mapa).
 */
export async function getNearbyDrivers(
  lat: number,
  lng: number,
  radiusKm = 10,
): Promise<NearbyDriver[]> {
  try {
    const url =
      `${MAIN_BASE_URL}/drivers/nearby?lat=${lat}&lng=${lng}&radius=${radiusKm}`;
    const response = await fetchWithTimeout(url);
    if (!response.ok) return [];
    const data: NearbyDriversResponse = await response.json();
    return data.success ? data.drivers : [];
  } catch (error) {
    console.warn('[goDeluxeApi] getNearbyDrivers error:', error);
    return [];
  }
}

// ─── 3. Detalle del conductor → RDS drivers_profile ──────────────────────────

/**
 * Obtiene la ficha completa de un conductor desde PostgreSQL.
 * Retorna null si no existe (404) o hay error de red.
 */
export async function getDriverDetail(
  driverId: string,
): Promise<DriverDetail | null> {
  try {
    const response = await fetchWithTimeout(
      `${MAIN_BASE_URL}/drivers/${encodeURIComponent(driverId)}`,
    );
    if (!response.ok) return null;
    return (await response.json()) as DriverDetail;
  } catch (error) {
    console.warn('[goDeluxeApi] getDriverDetail error:', error);
    return null;
  }
}

// ─── 4. Registro (Onboarding) de Conductor → RDS ─────────────────────────────

export interface RegisterDriverPayload {
  driverId: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  carModel: string;
  carColor: string;
  plates: string;
  licenseNumber: string;
  photoUrl: string;
}

export async function registerDriverToRDS(payload: RegisterDriverPayload): Promise<{ success: boolean; error?: string }> {
  try {
    const formData = new FormData();
    formData.append('driverId', payload.driverId);
    formData.append('fullName', payload.fullName);
    formData.append('email', payload.email);
    formData.append('phoneNumber', payload.phoneNumber);
    formData.append('carModel', payload.carModel);
    formData.append('carColor', payload.carColor);
    formData.append('plates', payload.plates);
    formData.append('licenseNumber', payload.licenseNumber);

    if (payload.photoUrl && !payload.photoUrl.startsWith('http')) {
      // Es un archivo local (file://...)
      const filename = payload.photoUrl.split('/').pop() || 'photo.jpg';
      formData.append('photo', {
        uri: payload.photoUrl,
        type: 'image/jpeg',
        name: filename,
      } as any);
    } else {
      // Fallback a URL en texto si existe (para pruebas)
      formData.append('photoUrl', payload.photoUrl);
    }

    const response = await fetchWithTimeout(`${MAIN_BASE_URL}/drivers`, {
      method: 'POST',
      // NO enviar JSON_HEADERS para que fetch arme el límite boundary de multipart automáticamente
      body: formData
    });

    if (response.status === 201) return { success: true };
    if (response.status === 409) return { success: false, error: 'El celular, placa, licencia o correo ya se encuentran registrados en el sistema.' };
    
    // Any other error
    const data = await response.json().catch(() => ({}));
    return { success: false, error: data?.error || `Error ${response.status}` };
  } catch (error: any) {
    console.warn('[goDeluxeApi] registerDriverToRDS error:', error);
    return { success: false, error: error.message };
  }
}

// ─── 4. Estimación de viaje → Google Distance Matrix ────────────────────────

/**
 * Calcula distancia, tiempo y tarifa estimada entre dos puntos.
 * Usa Google Distance Matrix en el backend + algoritmo de tarifa GoDeluxe:
 *   Base $30 + $8/km + $2/min → mínimo $45 MXN
 *
 * Retorna null si las coordenadas son inválidas o hay error de conexión.
 */
export async function estimateTrip(
  payload: TripEstimatePayload,
): Promise<TripEstimate | null> {
  try {
    const response = await fetchWithTimeout(`${MAIN_BASE_URL}/trips/estimate`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload),
    });
    if (!response.ok) return null;
    return (await response.json()) as TripEstimate;
  } catch (error) {
    console.warn('[goDeluxeApi] estimateTrip error:', error);
    return null;
  }
}

// ─── 5. Crear viaje formal → RDS trips ───────────────────────────────────────

/**
 * Registra un viaje como orden formal en PostgreSQL (tabla trips).
 * Devuelve el tripId (UUID) generado por RDS para rastreo.
 * Lanza excepción si falla — el llamador DEBE manejar el error (P0 crítico).
 */
export async function createTrip(
  payload: CreateTripPayload,
): Promise<TripRecord> {
  const response = await fetchWithTimeout(`${MAIN_BASE_URL}/trips`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      `[goDeluxeApi] createTrip falló ${response.status}: ${JSON.stringify(errorBody)}`,
    );
  }

  return (await response.json()) as TripRecord;
}
