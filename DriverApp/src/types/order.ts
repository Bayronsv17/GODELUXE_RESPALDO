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
  status?: 'PENDING' | 'ACCEPTED' | 'ARRIVED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | null;
  /** userId — identificador del pasajero */
  userId: string;
  /** Coordenadas — nombres reales en el schema godeluxe-dev */
  originLatitude: number;
  originLongitude: number;
  destLatitude: number;
  destLongitude: number;
  carId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  scheduledFor?: string | null;
  /** Fixed offer deadline supplied by the driver API; never reset by polling. */
  offerExpiresAt?: string | null;
  /** Lifecycle timestamps written by the driver transition API. */
  startedAt?: string | null;
  completedAt?: string | null;
  /** Campos de tarifa — calculados localmente */
  fareTotal?: number | null;
  /** Campos financieros bloqueados por servidor */
  baseFare?: number | null;
  multiplierApplied?: number | null;
  quoteAdjustment?: number | null;
  pricingVersion?: string | null;
  currency?: string | null;
  lockedAt?: string | null;
  /** Direcciones legibles opcionales */
  originAddress?: string | null;
  destAddress?: string | null;
  /** Preferencias del pasajero */
  preferences?: PassengerPreference[] | null;
  /** Nombre visible del pasajero */
  passengerUsername?: string | null;
  /** Distancia total del viaje (calculada por el backend) */
  distance?: number | null;
  /** Idioma preferido del pasajero para traducción de chat */
  passengerLocale?: string | null;
  /** Calificación que el pasajero dejó al conductor (1-5) */
  providerRating?: number | null;
  /** Comentario del pasajero sobre el conductor */
  providerComment?: string | null;
  /** Timestamp de cuándo el pasajero calificó */
  providerReviewedAt?: string | null;
  /** Calificación que el conductor dejó al pasajero (1-5) */
  passengerRating?: number | null;
  /** Comentario del conductor sobre el pasajero */
  passengerComment?: string | null;
  /** Timestamp de cuándo el conductor calificó */
  passengerReviewedAt?: string | null;
  /** Stripe payment intent ID associated with this order */
  paymentIntentId?: string | null;
  /** Financial status of the payment intent capture */
  paymentStatus?: string | null;
  /** Backend-ledger amounts. The phone displays these but never writes them. */
  amountAuthorizedCents?: number | null;
  amountCapturedCents?: number | null;
  platformFeeAmountCents?: number | null;
  providerEarningsAmountCents?: number | null;
  paymentProvider?: string | null;
  payoutStatus?: string | null;
  payoutId?: string | null;
  transferId?: string | null;
  /** Optional tip amount added by the passenger */
  tipAmount?: number | null;
}

