export type DriverStatus =
  | 'OFFLINE'
  | 'ONLINE'
  | 'ACCEPTED'
  | 'PICKING_UP_CLIENT'
  | 'ARRIVED'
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
