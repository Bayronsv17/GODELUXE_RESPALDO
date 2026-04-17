/**
 * restOrderService.ts
 *
 * Capa de acceso a datos para viajes usando la nueva infraestructura:
 *   - PostgreSQL (RDS) vía API Gateway para crear/actualizar viajes formales
 *   - Mantiene compatibilidad con Amplify durante la transición usando
 *     amplifyDataService para leer órdenes pendientes (AppSync subscriptions)
 *
 * Cuando el backend REST exponga endpoints completos de gestión de órdenes,
 * eliminar las funciones de Amplify y usar solo REST.
 */

import {
  fetchNewOrders as amplifyFetchNewOrders,
  fetchUnfulfilledOrders as amplifyFetchUnfulfilledOrders,
  updateOrderData as amplifyUpdateOrderData,
  updateDriverCar as amplifyUpdateDriverCar,
  getOrder as amplifyGetOrder,
  listUserCars as amplifyListUserCars,
  createDriverCar as amplifyCreateDriverCar,
} from './amplifyDataService';
import { createTrip, estimateTrip } from './goDeluxeApiService';
import { Order, Car } from '../types';
import { TripEstimatePayload, TripRecord } from '../types/restApiTypes';

// ─── Re-exportar funciones de Amplify para centralizar imports ────────────────
// Durante la migración, los hooks importan desde aquí en lugar de amplifyDataService
export const fetchNewOrders = amplifyFetchNewOrders;
export const fetchUnfulfilledOrders = amplifyFetchUnfulfilledOrders;
export const updateOrderData = amplifyUpdateOrderData;
export const updateDriverCar = amplifyUpdateDriverCar;
export const getOrder = amplifyGetOrder;
export const listUserCars = amplifyListUserCars;
export const createDriverCar = amplifyCreateDriverCar;

// ─── Crear viaje formal en RDS (nuevo) ───────────────────────────────────────

/**
 * Al aceptar una orden de AppSync, registra el viaje como registro formal
 * en PostgreSQL (tabla trips) y retorna el tripId asignado.
 *
 * Los campos origin/destination se mapean desde los campos de la Order.
 * Si el endpoint REST falla, el flujo de Amplify sigue funcionando
 * y el error se logea sin romper la experiencia del conductor.
 */
export async function registerTripInRDS(order: Order): Promise<TripRecord | null> {
  if (!order.originLat || !order.originLng || !order.destLat || !order.destLng) {
    console.warn('[restOrderService] registerTripInRDS: orden sin coordenadas completas', order.id);
    return null;
  }

  try {
    const trip = await createTrip({
      origin: { lat: order.originLat, lng: order.originLng },
      destination: { lat: order.destLat, lng: order.destLng },
      price: order.fareTotal ?? 0,
    });
    console.log('[restOrderService] Viaje registrado en RDS:', trip.tripId);
    return trip;
  } catch (error) {
    // Non-critical: Amplify maneja el estado de la orden igualmente
    console.warn('[restOrderService] No se pudo registrar el viaje en RDS:', error);
    return null;
  }
}

// ─── Estimación de tarifa (nuevo) ────────────────────────────────────────────

/**
 * Obtiene distancia, tiempo y tarifa estimada para un viaje.
 * Algoritmo aplicado en el backend:
 *   $30 base + $8/km + $2/min → mínimo $45 MXN
 */
export async function getTripEstimate(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
) {
  const payload: TripEstimatePayload = {
    origin: { lat: originLat, lng: originLng },
    destination: { lat: destLat, lng: destLng },
  };
  return estimateTrip(payload);
}
