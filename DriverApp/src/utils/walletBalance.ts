import type { DriverWalletSummary } from '../types';

export const walletTotalCents = (summary: Pick<DriverWalletSummary, 'availableCents' | 'pendingCents' | 'cashCommissionDueCents'>): number =>
  summary.availableCents + summary.pendingCents - summary.cashCommissionDueCents;
