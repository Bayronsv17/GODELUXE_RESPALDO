import { create } from 'zustand';
import type { DriverWalletSummary, StripeConnectAccount, WalletBalance, WalletTransaction } from '../types';
import { getSecureData, removeSecureData, saveSecureData } from '../utils/secureStorage';

export type WalletTabType = 'TRIPS' | 'PAYOUTS';
export type WalletDateFilter = 'TODAY' | 'WEEK' | 'MONTH' | 'ALL';

export const WALLET_CACHE_VERSION = 3;
export const WALLET_CACHE_TTL_MS = 60 * 1000;

export interface WalletHistoryCacheEntry {
  items: WalletTransaction[];
  nextToken: string | null;
  bufferedItems: WalletTransaction[];
  hasMore: boolean;
  fetchedAt: number;
}

export interface WalletCacheSnapshot {
  version: number;
  ownerId: string;
  walletBalance: WalletBalance | null;
  balanceFetchedAt: number | null;
  stripeAccount: StripeConnectAccount | null;
  backupMethod: DriverWalletSummary['backupMethod'] | null;
  historyByQuery: Record<string, WalletHistoryCacheEntry>;
  activeTab: WalletTabType;
  dateFilter: WalletDateFilter;
  fetchedAt: number;
  stripeFetchedAt: number | null;
}

export const getWalletHistoryQueryKey = (tab: WalletTabType, filter: WalletDateFilter) =>
  `${tab}:${filter}`;

export const getWalletCacheKey = (ownerId: string) => `wallet-cache:${ownerId}`;

const isWalletCacheSnapshot = (value: unknown): value is WalletCacheSnapshot => {
  const snapshot = value as Partial<WalletCacheSnapshot> | null;
  return Boolean(
    snapshot &&
    snapshot.version === WALLET_CACHE_VERSION &&
    typeof snapshot.ownerId === 'string' &&
    (snapshot.balanceFetchedAt === null || typeof snapshot.balanceFetchedAt === 'number') &&
    snapshot.historyByQuery !== null &&
    typeof snapshot.historyByQuery === 'object' &&
    typeof snapshot.activeTab === 'string' &&
    typeof snapshot.dateFilter === 'string' &&
    typeof snapshot.fetchedAt === 'number' &&
    Object.prototype.hasOwnProperty.call(snapshot, 'backupMethod'),
  );
};

export const readWalletCacheSnapshot = async (
  ownerId: string,
  options?: { maxAgeMs?: number; now?: number },
): Promise<WalletCacheSnapshot | null> => {
  try {
    const raw = await getSecureData(getWalletCacheKey(ownerId));
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!isWalletCacheSnapshot(parsed) || parsed.ownerId !== ownerId) {
      return null;
    }

    if (
      typeof options?.maxAgeMs === 'number' &&
      !isWalletCacheFresh(parsed, options.now, options.maxAgeMs)
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
};

export const writeWalletCacheSnapshot = async (
  ownerId: string,
  snapshot: Omit<WalletCacheSnapshot, 'version' | 'ownerId'>,
): Promise<void> => {
  try {
    await saveSecureData(
      getWalletCacheKey(ownerId),
      JSON.stringify({
        ...snapshot,
        version: WALLET_CACHE_VERSION,
        ownerId,
      }),
    );
  } catch {
    // Cache writes should never block wallet rendering.
  }
};

export const clearWalletCacheSnapshot = async (ownerId: string): Promise<void> => {
  try {
    await removeSecureData(getWalletCacheKey(ownerId));
  } catch {
    // Cache cleanup is best-effort.
  }
};

export const isWalletCacheFresh = (
  snapshot: Pick<WalletCacheSnapshot, 'fetchedAt'>,
  now = Date.now(),
  ttlMs = WALLET_CACHE_TTL_MS,
) => now - snapshot.fetchedAt < ttlMs;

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
  setStripeAccountSnapshot: (
    account: StripeConnectAccount | null,
    fetchedAt?: number | null
  ) => void;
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
  setStripeAccountSnapshot: (account, fetchedAt = Date.now()) =>
    set({
      stripeAccount: account,
      lastStripeFetchTime: fetchedAt,
    }),
}));
