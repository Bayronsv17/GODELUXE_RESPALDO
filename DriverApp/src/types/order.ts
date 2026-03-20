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

export interface Order {
  id: string;
  status: 'PENDING' | 'ACCEPTED' | 'COMPLETED' | 'CANCELLED';
  type: string;
  fareTotal?: number;
  fareBase?: number;
  fareDistance?: number;
  tipAmount?: number;
  passengerUsername: string; // Pasajero (propietario)
  carId?: string | null;
  createdAt?: string | null;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
}
