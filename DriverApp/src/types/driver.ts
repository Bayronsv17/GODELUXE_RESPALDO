export type DriverStatus =
  | 'OFFLINE'
  | 'ONLINE'
  | 'ACCEPTED'
  | 'PICKING_UP_CLIENT'
  | 'ARRIVED'
  | 'STARTED';

export type VehicleTier = 'Go Taxi' | 'Go Select' | 'Go Deluxe' | 'Go Crew' | 'Go Green';

export type ProviderStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface DriverDocuments {
  profilePhotoUri: string;
  licensePhotoUri: string;
  inePhotoUri: string;
  circulationCardPhotoUri: string;
}

export type DriverDocumentKey = keyof DriverDocuments;

export interface DriverAccount {
  userId: string;
  phone: string;
  firstName: string;
  lastName: string;
  city: string;
  curp: string;
  serviceType: 'AUTO';
  vehicleBrand?: string;
  vehicleModel: string;
  vehicleYear?: string;
  vehiclePlate: string;
  vehicleTier: VehicleTier;
  licenseNumberText?: string;
  autoColor?: string;
  earningsMultiplier: number;
  documents: DriverDocuments;
  createdAt: string;
  status: ProviderStatus;
  rejectionReason?: string;
  isBlocked?: boolean | null;
  blockedReason?: string | null;
  blockedAt?: string | null;
  activeSessionId?: string | null;
  activeSessionStartedAt?: string | null;
  activeSessionLastSeenAt?: string | null;
  activeSessionExpiresAt?: string | null;
}
