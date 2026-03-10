export type DriverStatus =
  | 'OFFLINE'
  | 'ONLINE'
  | 'PICKING_UP_CLIENT'
  | 'STARTED';

export type VehicleTier = 'DELUXE' | 'DELUXE_BLACK' | 'DELUXE_SUV';

export type ProviderStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface DriverDocuments {
  profilePhotoUri: string;
  licensePhotoUri: string;
  circulationCardPhotoUri: string;
}

export interface DriverAccount {
  userId: string;
  phone: string;
  firstName: string;
  lastName: string;
  city: string;
  curp: string;
  serviceType: 'AUTO';
  vehicleModel: string;
  vehiclePlate: string;
  vehicleTier: VehicleTier;
  earningsMultiplier: number;
  documents: DriverDocuments;
  createdAt: string;
  status: ProviderStatus;
}

export interface AuthSessionUser {
  userId: string;
  email: string;
  username: string;
}

export interface Car {
  id: string;
  type: string;
  latitude?: number | null;
  longitude?: number | null;
  heading?: number | null;
  isActive: boolean;
  userId: string;
  orderID?: string | null;
}

export interface Order {
  // Optional client-side fields (not persisted) for UI/notifications
  fareTotal?: number;
  fareBase?: number;
  fareDistance?: number;
  tipAmount?: number;
  riderName?: string;
  driverName?: string;
  id: string;
  status: 'NEW' | 'PICKING_UP_CLIENT' | 'STARTED' | 'COMPLETED' | 'CANCELLED';
  type: string;
  createdAt?: string | null;
  originLatitude: number;
  originLongitude: number;
  destLatitude: number;
  destLongitude: number;
  userId: string;
  carId?: string | null;
}
