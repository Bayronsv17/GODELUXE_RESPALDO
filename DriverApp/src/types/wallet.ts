export type TransactionType = 'TRIP_EARNING' | 'PAYOUT' | 'BONUS' | 'ADJUSTMENT' | 'FEE';
export type TransactionStatus = 'COMPLETED' | 'PENDING' | 'FAILED' | 'PROCESSING';

export interface WalletBalance {
  available: number;
  pending: number;
  currency: string;
  lastUpdated: string;
  saldoTarjetaCents: number;
  comisionEfectivoPendienteCents: number;
  balanceGeneralCents: number;
  isBlocked: boolean;
  cashPolicy?: {
    debtLimitCents: number;
    netBalanceCents: number;
    cashTripsAllowed: boolean;
  };
  weekStart?: string | null;
  lastMovementAt?: string | null;
}

export interface WalletTransaction {
  id: string;
  type: TransactionType;
  status: TransactionStatus;
  amount: number;
  net: number;
  fee: number;
  description: string;
  orderId?: string;
  createdAt: string;
  availableAt?: string;
  paymentMethod?: 'CASH' | 'CARD' | 'PENDING';
  destinationLast4?: string;
  destinationBankName?: string;
}

export interface StripeConnectAccount {
  status: 'NOT_CONNECTED' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'RESTRICTED' | 'ACTIVE';
  accountId?: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  requirements?: string[];
  bankLast4?: string;
  bankName?: string;
}
