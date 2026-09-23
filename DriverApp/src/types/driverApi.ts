import type { Car, Order } from './order';
import type { DriverDocuments, VehicleTier } from './driver';

export type DriverTripTransition = 'ARRIVED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export interface DriverOfferPage {
  items: Order[];
  nextToken: string | null;
}

export interface DriverActiveTripSnapshot {
  order: Order | null;
  car: Car | null;
}

export interface DriverTripMutationResult {
  orderId: string;
  carId: string;
  status: 'ACCEPTED' | DriverTripTransition;
  updatedAt: string;
  order: Order;
  car: Car;
}

export interface DriverAvailabilityResult {
  car: Car;
}

export interface DriverCarProvisionResult {
  car: Car;
  carId: string;
  created: boolean;
  updatedAt: string;
}

export interface DriverOnboardingResult {
  providerId: string;
  userId: string;
  status: 'PENDING_APPROVAL' | 'APPROVED';
  updatedAt: string;
}

export interface DriverLocationResult {
  car: Car;
  nearbyProjection: 'PENDING' | 'SYNCED' | 'DEGRADED';
}

export interface DriverSOSAlertResult {
  alertId: string;
  status: 'PENDING';
  createdAt: string;
  carId: string;
  orderId: string | null;
}

export interface DriverWalletSummary {
  availableCents: number;
  pendingCents: number;
  cashCommissionDueCents: number;
  currency: string;
  isBlocked: boolean;
  account: {
    status: 'NOT_CONNECTED' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'RESTRICTED' | 'ACTIVE';
    accountId?: string;
    chargesEnabled: boolean;
    payoutsEnabled: boolean;
    requirements?: string[];
    bankLast4?: string;
    bankName?: string;
  } | null;
  cashPolicy?: {
    debtLimitCents: number;
    netBalanceCents: number;
    cashTripsAllowed: boolean;
  };
  backupMethod?: {
    status: 'ACTIVE' | 'NOT_CONFIGURED';
    brand?: string | null;
    last4?: string | null;
    expMonth?: number | null;
    expYear?: number | null;
  };
}

export interface DriverPayoutPage {
  items: Array<{
    id: string;
    amountCents: number;
    currency: string;
    status: string;
    scheduledAt?: string | null;
    paidAt?: string | null;
    estimatedArrivalAt?: string | null;
    failureReason?: string | null;
    destinationLast4?: string | null;
    destinationBankName?: string | null;
  }>;
  nextToken: string | null;
}

export interface DriverTripHistoryPage {
  items: Order[];
  nextToken: string | null;
}

export interface DriverOnboardingLink {
  url: string;
  expiresAt: string;
}

export interface DriverConnectSession {
  clientSecret: string;
  accountId: string;
  expiresAt: string;
}

/** Ephemeral credentials for the native Stripe PaymentSheet setup flow. */
export interface DriverBackupSetupIntent {
  setupIntentId: string;
  clientSecret: string;
  customerId: string;
}

export interface DriverMessageRecord {
  id: string;
  orderId: string;
  senderId: string;
  senderRole: 'DRIVER' | 'PASSENGER' | 'PROVIDER';
  content: string;
  iv: string;
  createdAt: string;
}

export interface DriverMessagePage {
  items: DriverMessageRecord[];
  nextToken: string | null;
}

export interface DriverPrivateProfile {
  financialProfile?: import('./financialProfile').FinancialProfile;
  userId: string;
  phone: string;
  firstName: string;
  lastName: string;
  city: string;
  curp: string;
  vehicleBrand: string;
  vehicleModel: string;
  vehicleYear: string;
  vehiclePlate: string;
  vehicleTier: VehicleTier;
  licenseNumberText: string;
  autoColor: string;
  documents: DriverDocuments;
  createdAt: string;
  updatedAt?: string;
}

export interface DriverProviderSnapshot {
  userId: string;
  status: import('./driver').ProviderStatus;
  rejectionReason: string | null;
  earningsMultiplier: number | null;
  createdAt: string | null;
}

export interface DriverAccountSnapshot {
  profile: DriverPrivateProfile | null;
  provider: DriverProviderSnapshot | null;
}
