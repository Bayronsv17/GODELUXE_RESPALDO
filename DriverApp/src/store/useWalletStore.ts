import { create } from 'zustand';
import { StripeConnectAccount, WalletTransaction } from '../services/walletService';

interface WalletState {
  stripeAccount: StripeConnectAccount | null;
  stripeTransactions: WalletTransaction[];
  lastStripeFetchTime: number | null;
  setStripeData: (
    account: StripeConnectAccount | null,
    transactions: WalletTransaction[],
    fetchedAt?: number
  ) => void;
  clearStripeData: () => void;
}

export const useWalletStore = create<WalletState>((set) => ({
  stripeAccount: null,
  stripeTransactions: [],
  lastStripeFetchTime: null,
  setStripeData: (account, transactions, fetchedAt = Date.now()) =>
    set({
      stripeAccount: account,
      stripeTransactions: transactions,
      lastStripeFetchTime: fetchedAt,
    }),
  clearStripeData: () =>
    set({
      stripeAccount: null,
      stripeTransactions: [],
      lastStripeFetchTime: null,
    }),
}));
