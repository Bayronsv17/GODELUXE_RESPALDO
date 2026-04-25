export interface Car {
  id: string;
  type: string;
  latitude?: number | null;
  longitude?: number | null;
  heading?: number | null;
  isAvailable: boolean;
  driverUsername: string;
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
  status?: 'PENDING' | 'ACCEPTED' | 'COMPLETED' | 'CANCELLED' | null;
  type?: string | null;
  fareTotal?: number | null;
  fareBase?: number | null;
  fareDistance?: number | null;
  tipAmount?: number | null;
  /** Nombre de usuario del pasajero — nombre real en AppSync schema */
  passengerUsername: string;
  carId?: string | null;
  createdAt?: string | null;
  /** Coordenadas — nombres reales en AppSync schema (amplify_outputs.json) */
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  /** Direcciones legibles opcionales */
  originAddress?: string | null;
  destAddress?: string | null;
  /** Preferencias del pasajero — opcional para compatibilidad con órdenes antiguas */
  preferences?: PassengerPreference[] | null;
  /** Idioma preferido del pasajero para traducción de chat */
  passengerLocale?: string | null;
}


