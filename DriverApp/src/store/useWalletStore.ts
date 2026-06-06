import { create } from 'zustand';
import { StripeConnectAccount, WalletBalance, WalletTransaction } from '../services/walletService';

interface WalletState {
  stripeAccount: StripeConnectAccount | null;
  stripeBalance: WalletBalance | null;
  stripeTransactions: WalletTransaction[];
  lastStripeFetchTime: number | null;
  setStripeData: (
    account: StripeConnectAccount | null,
    balance: WalletBalance | null,
    transactions: WalletTransaction[]
  ) => void;
  clearStripeData: () => void;
}

export const useWalletStore = create<WalletState>((set) => ({
  stripeAccount: null,
  stripeBalance: null,
  stripeTransactions: [],
  lastStripeFetchTime: null,
  setStripeData: (account, balance, transactions) =>
    set({
      stripeAccount: account,
      stripeBalance: balance,
      stripeTransactions: transactions,
      lastStripeFetchTime: Date.now(),
    }),
  clearStripeData: () =>
    set({
      stripeAccount: null,
      stripeBalance: null,
      stripeTransactions: [],
      lastStripeFetchTime: null,
    }),
}));
