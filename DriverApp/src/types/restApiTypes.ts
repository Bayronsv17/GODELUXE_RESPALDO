/**
 * restApiTypes.ts
 * Tipos TypeScript para las respuestas de la nueva API REST de GoDeluxe.
 * Cubre todos los endpoints documentados de API Gateway + Redis + RDS.
 */

// ─── Driver Location (Redis) ────────────────────────────────────────────────

export interface UpdateLocationPayload {
  driverId: string;
  lat: number;
  lng: number;
}

export interface UpdateLocationResponse {
  success: boolean;
  message?: string;
  error?: string;
}

// ─── Nearby Drivers (Redis GEOSEARCH) ───────────────────────────────────────

export interface NearbyDriverVehicle {
  model: string;
  color: string;
  plate: string;
}

export interface NearbyDriver {
  id: string;
  lat: number;
  lng: number;
  rating: number;
  vehicle: NearbyDriverVehicle;
}

export interface NearbyDriversResponse {
  success: boolean;
  drivers: NearbyDriver[];
}

// ─── Driver Detail (RDS drivers_profile) ─────────────────────────────────────

export interface DriverDetailVehicle {
  model: string;
  color: string;
  plate: string;
}

export interface DriverDetail {
  id: string;
  name: string;
  phoneMasked: string;
  vehicle: DriverDetailVehicle;
  rating: number;
  photo_url: string;
}

// ─── Trip Estimate (Google Distance Matrix + fare calc) ──────────────────────

export interface TripEstimatePayload {
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  rideType?: string;
}

export interface EstimatedFare {
  amount: number;
  currency: 'MXN';
}

export interface TripEstimate {
  distance_m: number;
  duration_s: number;
  estimatedFare: EstimatedFare;
  suggestedDriverETA_s: number;
}

// ─── Create Trip (RDS trips table) ───────────────────────────────────────────

export interface CreateTripPayload {
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  price: number;
}

export type TripStatus =
  | 'searching'
  | 'requested'
  | 'accepted'
  | 'started'
  | 'completed'
  | 'cancelled';

export interface TripRecord {
  tripId: string;
  status: TripStatus;
  createdAt: string; // ISO 8601
}

// ─── Generic error shape from API Gateway ────────────────────────────────────

export interface ApiError {
  error: string;
  recibido?: Record<string, unknown>;
  ayuda?: string;
}
