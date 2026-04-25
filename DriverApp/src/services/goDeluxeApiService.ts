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
    // El backend espera JSON, no multipart/form-data
    // photoUrl es opcional — se omite si es una URI local (file://)
    const jsonBody: Record<string, string> = {
      driverId:      payload.driverId,
      fullName:      payload.fullName,
      email:         payload.email,
      phoneNumber:   payload.phoneNumber,
      carModel:      payload.carModel,
      carColor:      payload.carColor || 'N/A',
      plates:        payload.plates,
      licenseNumber: payload.licenseNumber,
    };

    // Solo incluir photoUrl si es una URL HTTP (no una ruta local del dispositivo)
    if (payload.photoUrl && payload.photoUrl.startsWith('http')) {
      jsonBody.photoUrl = payload.photoUrl;
    }

    const response = await fetchWithTimeout(`${MAIN_BASE_URL}/drivers`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(jsonBody),
    });

    if (response.status === 201 || response.status === 200) return { success: true };
    if (response.status === 409) return { success: false, error: 'El celular, placa, licencia o correo ya se encuentran registrados en el sistema.' };

    // Intentar leer el cuerpo del error para todos los casos de fallo
    const errorBody = await response.json().catch(() => ({}));
    console.warn(`[goDeluxeApi] registerDriverToRDS: status=${response.status}`, JSON.stringify(errorBody));

    if (response.status === 500) {
      // Algunos backends retornan 500 cuando el registro ya existe (bug del backend)
      // Revisamos si el mensaje indica un conflicto de clave única (conductor ya registrado)
      const msg = (errorBody?.error || errorBody?.message || '').toLowerCase();
      if (
        msg.includes('already') || msg.includes('duplicate') ||
        msg.includes('exist') || msg.includes('registrado') ||
        msg.includes('unique') || msg.includes('database insertion')
      ) {
        // Conductor ya registrado en el backend → tratar como éxito para que pueda continuar
        console.warn('[goDeluxeApi] Conductor ya existía en DB — tratando como éxito:', errorBody);
        return { success: true };
      }
      return { success: false, error: `Error del servidor (500): ${errorBody?.error || errorBody?.message || 'Sin detalles'}. Contacta a soporte.` };
    }

    return { success: false, error: errorBody?.error || errorBody?.message || `Error ${response.status}. Contacta a soporte si el problema persiste.` };
  } catch (error: any) {
    console.warn('[goDeluxeApi] registerDriverToRDS error:', error);
    if (error?.name === 'AbortError') {
      return { success: false, error: 'Tiempo de espera agotado. Verifica tu conexión a internet e intenta nuevamente.' };
    }
    return { success: false, error: 'Sin conexión a internet. Verifica tu red e intenta nuevamente.' };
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

// ─── 6. Cambiar disponibilidad del conductor → RDS drivers_profile ────────────

export type DriverAvailabilityStatus = 'ONLINE' | 'OFFLINE';

export interface UpdateDriverStatusResponse {
  message: string;
  data: {
    driver_id: string;
    status: DriverAvailabilityStatus;
  };
}

/**
 * Notifica al backend si el conductor está disponible o no.
 * Llamar al ponerse Online (antes de iniciar el timer GPS)
 * y al ponerse Offline (después de detener el timer GPS).
 *
 * Lanza excepción si falla — el llamador debe manejar el error
 * y revertir el estado UI (P0 crítico).
 */
export async function updateDriverStatus(
  driverId: string,
  status: DriverAvailabilityStatus,
): Promise<UpdateDriverStatusResponse> {
  const response = await fetchWithTimeout(
    `${MAIN_BASE_URL}/drivers/${encodeURIComponent(driverId)}/status`,
    {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ status }),
    },
  );
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      `[goDeluxeApi] updateDriverStatus ${status} falló ${response.status}: ${JSON.stringify(body)}`,
    );
  }
  return (await response.json()) as UpdateDriverStatusResponse;
}

// ─── 7. Gestión del ciclo de vida del viaje → RDS trips ──────────────────────

export type TripLifecycleStatus = 'accepted' | 'started' | 'completed' | 'cancelled';

export interface UpdateTripStatusPayload {
  status: TripLifecycleStatus;
  driverId?: string; // Requerido solo al aceptar
}

export interface UpdateTripStatusResponse {
  message: string;
  trip: {
    id: string;
    status: TripLifecycleStatus;
    driver_id?: string;
  };
}

/**
 * Actualiza el estado de un viaje en la máquina de estados del backend.
 * FLUJO VÁLIDO (no se pueden saltar pasos):
 *   searching → accepted → started → completed
 *       ↓           ↓
 *   cancelled   cancelled
 *
 * driverId es OBLIGATORIO solo al llamar con status "accepted".
 * Lanza excepción si la transición no es válida.
 */
export async function updateTripStatus(
  tripId: string,
  status: TripLifecycleStatus,
  driverId?: string,
): Promise<UpdateTripStatusResponse> {
  const payload: UpdateTripStatusPayload = { status };
  if (status === 'accepted' && driverId) {
    payload.driverId = driverId;
  }
  const response = await fetchWithTimeout(
    `${MAIN_BASE_URL}/trips/${encodeURIComponent(tripId)}`,
    {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      `[goDeluxeApi] updateTripStatus ${status} falló ${response.status}: ${JSON.stringify(body)}`,
    );
  }
  return (await response.json()) as UpdateTripStatusResponse;
}

// ─── 8. Historial de viajes del conductor → RDS trips ────────────────────────

export interface RestTripRecord {
  id: string;
  status: string;
  origin_address: string;
  destination_address: string;
  origin_coords: { x: number; y: number };
  destination_coords: { x: number; y: number };
  price: string; // Viene como string — parsear con parseFloat()
  created_at: string; // ISO 8601
  finished_at: string | null;
}

export interface DriverTripHistoryResponse {
  count: number;
  trips: RestTripRecord[];
}

/**
 * Obtiene el historial de viajes del conductor desde PostgreSQL.
 * Calcula ganancias sumando el campo `price` de los trips con status "completed".
 * Retorna { count: 0, trips: [] } en caso de error de red (safe fallback).
 */
export async function getDriverTripHistory(
  driverId: string,
): Promise<DriverTripHistoryResponse> {
  try {
    const response = await fetchWithTimeout(
      `${MAIN_BASE_URL}/trips/driver/${encodeURIComponent(driverId)}`,
    );
    if (!response.ok) return { count: 0, trips: [] };
    return (await response.json()) as DriverTripHistoryResponse;
  } catch (error) {
    console.warn('[goDeluxeApi] getDriverTripHistory error:', error);
    return { count: 0, trips: [] };
  }
}

