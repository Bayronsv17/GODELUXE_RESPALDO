/**
 * Tipos alineados con el schema AppSync godeluxe-dev.
 *
 * Campos clave del schema:
 *   Car:   id, type, latitude, longitude, heading, isActive, userId, orderID
 *   Order: id, type, status, originLatitude, originLongitude, destLatitude,
 *          destLongitude, userId, carId, createdAt
 */

export interface Car {
  id: string;
  type: string;
  latitude?: number | null;
  longitude?: number | null;
  heading?: number | null;
  /** isActive — campo real del schema godeluxe-dev */
  isActive: boolean;
  /** userId — identificador del conductor (Cognito sub) */
  userId: string;
  orderID?: string | null;
}

/**
 * Preferencias del pasajero enviadas al aceptar un viaje.
 * Se muestran al conductor como etiquetas flotantes.
 */
export type PassengerPreference =
  | 'quiet_ride'       // Viaje callado
  | 'needs_assistance' // Requiere ayuda
  | 'cold_ac'          // Clima frío
  | 'warm_ac'          // Clima cálido
  | 'no_music'         // Sin música
  | 'pet_friendly'     // Viaja con mascota
  | 'luggage';         // Equipaje

export interface Order {
  id: string;
  type: string;
  /** status — String en el schema godeluxe-dev */
  status?: 'PENDING' | 'ACCEPTED' | 'COMPLETED' | 'CANCELLED' | null;
  /** userId — identificador del pasajero */
  userId: string;
  /** Coordenadas — nombres reales en el schema godeluxe-dev */
  originLatitude: number;
  originLongitude: number;
  destLatitude: number;
  destLongitude: number;
  carId?: string | null;
  createdAt?: string | null;
  /** Campos de tarifa — calculados localmente */
  fareTotal?: number | null;
  /** Direcciones legibles opcionales */
  originAddress?: string | null;
  destAddress?: string | null;
  /** Preferencias del pasajero */
  preferences?: PassengerPreference[] | null;
  /** Idioma preferido del pasajero para traducción de chat */
  passengerLocale?: string | null;
}
