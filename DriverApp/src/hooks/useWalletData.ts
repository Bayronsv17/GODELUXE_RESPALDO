import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useTranslation } from 'react-i18next';
import { walletTotalCents } from '../utils/walletBalance';
import {
  createDriverConnectSession,
  createDriverBackupSetupIntent,
  confirmDriverBackupSetupIntent,
  createDriverBackupMethodLink,
  confirmDriverBackupMethod,
  getDriverWallet,
  listDriverPayouts,
  listDriverTripHistory,
  attachDriverBankAccount,
  submitSavedDriverIdentityDocument,
} from '../services/driverApiService';
import type { DriverWalletSummary, Order, StripeConnectAccount, WalletBalance, WalletTransaction } from '../types';
import {
  WALLET_CACHE_TTL_MS,
  type WalletCacheSnapshot,
  type WalletDateFilter,
  type WalletHistoryCacheEntry,
  type WalletTabType,
  getWalletHistoryQueryKey,
  readWalletCacheSnapshot,
  writeWalletCacheSnapshot,
} from '../store/useWalletStore';

export type WalletLoadStatus = 'idle' | 'loading' | 'refreshing' | 'success' | 'error';

const PAGE_SIZE = 10;
const STRIPE_PLATFORM_SETUP_CODES = new Set([
  'account_create_activation_required',
  'cannot_create_connected_account',
  'cannot_create_new_account_rejected',
  'connect_identity_not_verified',
  'connect_profile_not_submitted',
  'platform_registration_required',
]);

export const getWalletFilterFromDate = (filter: WalletDateFilter): string | undefined => {
  if (filter === 'ALL') return undefined;
  const date = new Date();
  if (filter === 'WEEK') date.setDate(date.getDate() - 6);
  if (filter === 'MONTH') date.setDate(date.getDate() - 29);
  date.setHours(0, 0, 0, 0);
  return date.toISOString();
};

const isFresh = (timestamp: number | null | undefined) =>
  Boolean(timestamp && Date.now() - timestamp < WALLET_CACHE_TTL_MS);

const toWalletBalance = (summary: DriverWalletSummary): WalletBalance => ({
  available: summary.availableCents,
  pending: summary.pendingCents,
  currency: summary.currency,
  lastUpdated: new Date().toISOString(),
  saldoTarjetaCents: summary.availableCents + summary.pendingCents,
  comisionEfectivoPendienteCents: summary.cashCommissionDueCents,
  balanceGeneralCents: walletTotalCents(summary),
  isBlocked: summary.isBlocked,
  cashPolicy: summary.cashPolicy,
});

const CARD_PAYMENT_STATUSES = new Set(['AUTHORIZED', 'PENDING_CAPTURE', 'CAPTURED', 'SUCCEEDED']);

export const resolveWalletPaymentMethod = (order: Pick<Order, 'paymentProvider' | 'paymentStatus' | 'paymentIntentId'>) => {
  const provider = String(order.paymentProvider ?? '').trim().toUpperCase();
  const status = String(order.paymentStatus ?? '').trim().toUpperCase();
  if (provider === 'CASH') return 'CASH' as const;
  if (provider === 'STRIPE' || provider === 'CARD' || Boolean(order.paymentIntentId) || CARD_PAYMENT_STATUSES.has(status)) return 'CARD' as const;
  return 'PENDING' as const;
};

export const toTripTransaction = (order: Order): WalletTransaction => {
  const canonicalCents = (value: unknown): number | null =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
  const captured = canonicalCents(order.amountCapturedCents);
  const canonicalFee = canonicalCents(order.platformFeeAmountCents);
  const canonicalNet = canonicalCents(order.providerEarningsAmountCents);
  const paymentStatus = String(order.paymentStatus ?? '').toUpperCase();
  const paymentProvider = String(order.paymentProvider ?? '').toUpperCase();
  const paymentMethod = resolveWalletPaymentMethod(order);
  const coherentAmounts = captured !== null
    && captured > 0
    && canonicalFee !== null
    && canonicalNet !== null
    && canonicalFee + canonicalNet === captured;
  const capturedCard = ['STRIPE', 'CARD'].includes(paymentProvider)
    && paymentStatus === 'CAPTURED'
    && Boolean(order.paymentIntentId?.trim());
  const canonicalCash = paymentProvider === 'CASH' && !order.paymentIntentId;
  const isFinanciallySettled = order.status === 'COMPLETED'
    && coherentAmounts
    && (capturedCard || canonicalCash);
  const gross = isFinanciallySettled ? captured! : 0;
  const fee = isFinanciallySettled ? canonicalFee! : 0;
  const net = isFinanciallySettled ? canonicalNet! : 0;
  return {
    id: order.id,
    orderId: order.id,
    type: 'TRIP_EARNING',
    status: isFinanciallySettled ? 'COMPLETED' : 'PENDING',
    amount: gross,
    net,
    fee,
    description: [order.originAddress, order.destAddress].filter(Boolean).join(' - ') || 'Viaje completado',
    createdAt: order.createdAt ?? new Date(0).toISOString(),
    paymentMethod,
  };
};

const toPayoutTransaction = (payout: Awaited<ReturnType<typeof listDriverPayouts>>['items'][number]): WalletTransaction => ({
  id: payout.id,
  type: 'PAYOUT',
  status: payout.status === 'PAID' ? 'COMPLETED' : ['FAILED', 'CANCELED'].includes(payout.status) ? 'FAILED' : 'PENDING',
  amount: -payout.amountCents,
  net: -payout.amountCents,
  fee: 0,
  description: payout.failureReason || 'Deposito semanal',
  createdAt: payout.paidAt ?? payout.scheduledAt ?? new Date(0).toISOString(),
  availableAt: payout.estimatedArrivalAt ?? undefined,
  destinationLast4: payout.destinationLast4 ?? undefined,
  destinationBankName: payout.destinationBankName ?? undefined,
});

const initialCache = (): Omit<WalletCacheSnapshot, 'version' | 'ownerId'> => ({
  walletBalance: null,
  balanceFetchedAt: null,
  stripeAccount: null,
  backupMethod: null,
  historyByQuery: {},
  activeTab: 'TRIPS',
  dateFilter: 'ALL',
  fetchedAt: 0,
  stripeFetchedAt: null,
});

interface UseWalletDataOptions {
  driverToken?: string;
  resolvedCarId: string | null;
  onPayoutEvent?: (payout: unknown) => void;
}

export function useWalletData({
  driverToken,
  resolvedCarId,
  onPayoutEvent: _onPayoutEvent,
}: UseWalletDataOptions) {
  const { t } = useTranslation();
  const [activeTab, setActiveTabState] = useState<WalletTabType>('TRIPS');
  const [dateFilter, setDateFilterState] = useState<WalletDateFilter>('ALL');
  const [walletBalance, setWalletBalance] = useState<WalletBalance | null>(null);
  const [stripeAccount, setStripeAccount] = useState<StripeConnectAccount | null>(null);
  const [backupMethod, setBackupMethod] = useState<DriverWalletSummary['backupMethod'] | null>(null);
  const [cashPolicy, setCashPolicy] = useState<DriverWalletSummary['cashPolicy'] | null>(null);
  const [histories, setHistories] = useState<Record<string, WalletHistoryCacheEntry>>({});
  const [balanceStatus, setBalanceStatus] = useState<WalletLoadStatus>('idle');
  const [stripeStatus, setStripeStatus] = useState<WalletLoadStatus>('idle');
  const [historyStatuses, setHistoryStatuses] = useState<Record<string, WalletLoadStatus>>({});
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [stripeError, setStripeError] = useState<string | null>(null);
  const [historyErrors, setHistoryErrors] = useState<Record<string, string | null>>({});
  const [hydrated, setHydrated] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const mountedRef = useRef(true);
  const payoutEventRef = useRef(_onPayoutEvent);
  const cacheRef = useRef(initialCache());
  const activeTabRef = useRef(activeTab);
  const dateFilterRef = useRef(dateFilter);
  const summaryRequestRef = useRef(0);
  const historyRequestRef = useRef<Record<string, number>>({});
  const identitySyncRef = useRef({ inFlight: false, lastAttemptAt: 0 });
  const ownerId = driverToken || resolvedCarId || 'driver-session';

  useEffect(() => {
    identitySyncRef.current = { inFlight: false, lastAttemptAt: 0 };
  }, [ownerId]);

  const currentKey = getWalletHistoryQueryKey(activeTab, dateFilter);
  const currentHistory = histories[currentKey];
  const transactions = currentHistory?.items ?? [];
  const historyStatus = historyStatuses[currentKey] ?? 'idle';
  const historyError = historyErrors[currentKey] ?? null;

  const persistCache = useCallback(async () => {
    await writeWalletCacheSnapshot(ownerId, cacheRef.current);
  }, [ownerId]);

  const patchCache = useCallback(async (patch: Partial<Omit<WalletCacheSnapshot, 'version' | 'ownerId'>>) => {
    cacheRef.current = { ...cacheRef.current, ...patch };
    await persistCache();
  }, [persistCache]);

  const refreshSummary = useCallback(async (force = false) => {
    if (!force && isFresh(cacheRef.current.balanceFetchedAt)) return cacheRef.current.walletBalance;
    const requestId = ++summaryRequestRef.current;
    setBalanceStatus(cacheRef.current.walletBalance ? 'refreshing' : 'loading');
    setStripeStatus(cacheRef.current.stripeFetchedAt ? 'refreshing' : 'loading');
    setBalanceError(null);
    setStripeError(null);
    try {
      const summary = await getDriverWallet({ refreshStripe: force });
      if (!mountedRef.current || requestId !== summaryRequestRef.current) return null;
      const balance = toWalletBalance(summary);
      const account = summary.account as StripeConnectAccount | null;
      const fetchedAt = Date.now();
      setWalletBalance(balance);
      setStripeAccount(account);
      setBackupMethod(summary.backupMethod ?? null);
      setCashPolicy(summary.cashPolicy ?? null);
      setBalanceStatus('success');
      setStripeStatus('success');
      await patchCache({
        walletBalance: balance,
        balanceFetchedAt: fetchedAt,
        stripeAccount: account,
        backupMethod: summary.backupMethod ?? null,
        stripeFetchedAt: fetchedAt,
        fetchedAt,
      });
      if (account?.bankLast4 && !identitySyncRef.current.inFlight
        && Date.now() - identitySyncRef.current.lastAttemptAt > 60_000) {
        identitySyncRef.current = { inFlight: true, lastAttemptAt: Date.now() };
        void submitSavedDriverIdentityDocument().catch(error => {
          if (mountedRef.current) setStripeError(error instanceof Error
            ? `No se pudo enviar la INE guardada a Stripe: ${error.message}`
            : 'No se pudo enviar la INE guardada a Stripe.');
        }).finally(() => {
          identitySyncRef.current.inFlight = false;
        });
      }
      return balance;
    } catch (error) {
      if (!mountedRef.current || requestId !== summaryRequestRef.current) return null;
      const message = error instanceof Error ? error.message : t('wallet.balanceUpdateError', 'No se pudo actualizar el saldo.');
      setBalanceStatus('error');
      setStripeStatus('error');
      setBalanceError(message);
      setStripeError(message);
      return null;
    }
  }, [patchCache, t]);

  const commitHistory = useCallback(async (key: string, entry: WalletHistoryCacheEntry) => {
    const historyByQuery = { ...cacheRef.current.historyByQuery, [key]: entry };
    cacheRef.current = { ...cacheRef.current, historyByQuery, fetchedAt: entry.fetchedAt };
    if (mountedRef.current) setHistories(historyByQuery);
    await persistCache();
  }, [persistCache]);

  const loadHistory = useCallback(async (tab: WalletTabType, filter: WalletDateFilter, force = false) => {
    const key = getWalletHistoryQueryKey(tab, filter);
    const cached = cacheRef.current.historyByQuery[key];
    if (!force && cached && isFresh(cached.fetchedAt)) return cached;
    const requestId = (historyRequestRef.current[key] ?? 0) + 1;
    historyRequestRef.current[key] = requestId;
    setHistoryStatuses(previous => ({ ...previous, [key]: cached?.items.length ? 'refreshing' : 'loading' }));
    setHistoryErrors(previous => ({ ...previous, [key]: null }));
    try {
      let items: WalletTransaction[];
      let nextToken: string | null;
      if (tab === 'TRIPS') {
        const page = await listDriverTripHistory({ limit: PAGE_SIZE, fromDate: getWalletFilterFromDate(filter) });
        items = page.items.map(toTripTransaction);
        nextToken = page.nextToken;
      } else {
        const page = await listDriverPayouts();
        items = page.items.map(toPayoutTransaction);
        nextToken = page.nextToken;
        if (cached) {
          const previousStatuses = new Map(cached.items.map(item => [item.id, item.status]));
          page.items.forEach(payout => {
            const current = toPayoutTransaction(payout);
            const previous = previousStatuses.get(current.id);
            if (previous && previous !== current.status && ['PAID', 'FAILED', 'CANCELED'].includes(payout.status)) {
              payoutEventRef.current?.(payout);
            }
          });
        }
      }
      if (!mountedRef.current || requestId !== historyRequestRef.current[key]) return null;
      const entry: WalletHistoryCacheEntry = {
        items,
        bufferedItems: [],
        nextToken,
        hasMore: Boolean(nextToken),
        fetchedAt: Date.now(),
      };
      setHistoryStatuses(previous => ({ ...previous, [key]: 'success' }));
      await commitHistory(key, entry);
      return entry;
    } catch (error) {
      if (!mountedRef.current || requestId !== historyRequestRef.current[key]) return null;
      const message = error instanceof Error
        ? error.message
        : t('wallet.historyUnavailable', 'No se pudo cargar el historial.');
      setHistoryStatuses(previous => ({ ...previous, [key]: 'error' }));
      setHistoryErrors(previous => ({
        ...previous,
        [key]: message,
      }));
      return null;
    }
  }, [commitHistory, t]);

  const loadMoreHistory = useCallback(async () => {
    const tab = activeTabRef.current;
    const filter = dateFilterRef.current;
    const key = getWalletHistoryQueryKey(tab, filter);
    const current = cacheRef.current.historyByQuery[key];
    if (!current?.nextToken || loadingMore) return;
    setLoadingMore(true);
    try {
      let additions: WalletTransaction[];
      let nextToken: string | null;
      if (tab === 'TRIPS') {
        const page = await listDriverTripHistory({
          limit: PAGE_SIZE,
          nextToken: current.nextToken,
          fromDate: getWalletFilterFromDate(filter),
        });
        additions = page.items.map(toTripTransaction);
        nextToken = page.nextToken;
      } else {
        const page = await listDriverPayouts(current.nextToken);
        additions = page.items.map(toPayoutTransaction);
        nextToken = page.nextToken;
      }
      const seen = new Set(current.items.map(item => item.id));
      await commitHistory(key, {
        ...current,
        items: [...current.items, ...additions.filter(item => !seen.has(item.id))],
        nextToken,
        hasMore: Boolean(nextToken),
        fetchedAt: Date.now(),
      });
    } finally {
      if (mountedRef.current) setLoadingMore(false);
    }
  }, [commitHistory, loadingMore]);

  const setActiveTab = useCallback((tab: WalletTabType) => {
    activeTabRef.current = tab;
    setActiveTabState(tab);
    void patchCache({ activeTab: tab });
  }, [patchCache]);

  const setDateFilter = useCallback((filter: WalletDateFilter) => {
    dateFilterRef.current = filter;
    setDateFilterState(filter);
    void patchCache({ dateFilter: filter });
  }, [patchCache]);

  const refreshCurrent = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([
        refreshSummary(true),
        loadHistory(activeTabRef.current, dateFilterRef.current, true),
      ]);
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  }, [loadHistory, refreshSummary, refreshing]);

  const startStripeOnboarding = useCallback(async () => {
    try {
      return await createDriverConnectSession({
        idempotencyKey: `connect-session:${ownerId}:${Date.now()}`,
      });
    } catch (error) {
      const apiError = error && typeof error === 'object'
        ? error as { code?: string; details?: { stripeCode?: unknown } | null }
        : null;
      if (apiError?.code === 'STRIPE_NOT_CONFIGURED') {
        throw new Error(t(
          'wallet.paymentSetupUnavailable',
          'Bank deposits are temporarily unavailable. Please try again later.',
        ));
      }
      const stripeCode = typeof apiError?.details?.stripeCode === 'string'
        ? apiError.details.stripeCode
        : null;
      if (apiError?.code === 'STRIPE_ACCOUNT_CREATION_FAILED' && stripeCode) {
        if (STRIPE_PLATFORM_SETUP_CODES.has(stripeCode)) {
          throw new Error(t(
            'wallet.stripePlatformSetupRequired',
            'Stripe has not enabled this GO DELUXE platform to create driver accounts yet. Complete the Connect platform setup and try again. Reference: {{code}}.',
            { code: stripeCode },
          ));
        }
        throw new Error(t(
          'wallet.stripeAccountCreationRejected',
          'Stripe rejected the driver account setup. Try again or contact support. Reference: {{code}}.',
          { code: stripeCode },
        ));
      }
      throw error;
    }
  }, [ownerId, t]);

  const startBackupMethodSetup = useCallback(async () => createDriverBackupMethodLink({
    consentAccepted: true,
    idempotencyKey: `backup-method:${ownerId}:${Date.now()}`,
  }), [ownerId]);

  const startBackupMethodSetupIntent = useCallback(async () => createDriverBackupSetupIntent({
    consentAccepted: true,
    idempotencyKey: `backup-setup-intent:${ownerId}:${Date.now()}`,
  }), [ownerId]);

  const confirmBackupMethodSetupIntent = useCallback(async (setupIntentId: string) => {
    const result = await confirmDriverBackupSetupIntent({
      setupIntentId,
      idempotencyKey: `backup-setup-confirm:${ownerId}:${setupIntentId}`,
    });
    if (mountedRef.current) setBackupMethod(result.backupMethod);
    await refreshSummary(true);
    return result;
  }, [ownerId, refreshSummary]);

  const confirmBackupMethodSetup = useCallback(async (sessionId: string) => {
    const result = await confirmDriverBackupMethod({
      sessionId,
      idempotencyKey: `backup-confirm:${ownerId}:${sessionId}`,
    });
    await refreshSummary(true);
    return result;
  }, [ownerId, refreshSummary]);

  const refreshBalance = useCallback(async (force = false) => {
    await refreshSummary(force);
    return cacheRef.current.walletBalance;
  }, [refreshSummary]);

  const refreshStripe = useCallback(async (force = false) => {
    const refreshed = await refreshSummary(force);
    if (force && !refreshed) {
      throw new Error(t(
        'wallet.statusRefreshErrorMessage',
        'Your information was sent, but the latest Stripe status could not be loaded.',
      ));
    }
    return cacheRef.current.stripeAccount;
  }, [refreshSummary, t]);

  useEffect(() => {
    payoutEventRef.current = _onPayoutEvent;
  }, [_onPayoutEvent]);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    void readWalletCacheSnapshot(ownerId).then(snapshot => {
      if (cancelled || !snapshot) return;
      cacheRef.current = {
        walletBalance: snapshot.walletBalance,
        balanceFetchedAt: snapshot.balanceFetchedAt,
        stripeAccount: snapshot.stripeAccount,
        backupMethod: snapshot.backupMethod ?? null,
        historyByQuery: snapshot.historyByQuery,
        activeTab: snapshot.activeTab,
        dateFilter: snapshot.dateFilter,
        fetchedAt: snapshot.fetchedAt,
        stripeFetchedAt: snapshot.stripeFetchedAt,
      };
      activeTabRef.current = snapshot.activeTab;
      dateFilterRef.current = snapshot.dateFilter;
      setWalletBalance(snapshot.walletBalance);
      setStripeAccount(snapshot.stripeAccount);
      setBackupMethod(snapshot.backupMethod ?? null);
      setHistories(snapshot.historyByQuery);
      setActiveTabState(snapshot.activeTab);
      setDateFilterState(snapshot.dateFilter);
    }).finally(() => !cancelled && setHydrated(true));
    return () => {
      cancelled = true;
      mountedRef.current = false;
    };
  }, [ownerId]);

  useEffect(() => {
    if (!hydrated) return;
    void refreshSummary(false);
    void loadHistory(activeTab, dateFilter, false).then(() => {
      if (!mountedRef.current) return;
      const inactiveTab: WalletTabType = activeTab === 'TRIPS' ? 'PAYOUTS' : 'TRIPS';
      void loadHistory(inactiveTab, dateFilter, false);
    });
  }, [activeTab, dateFilter, hydrated, loadHistory, refreshSummary]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refreshCurrent();
    });
    return () => subscription.remove();
  }, [refreshCurrent]);

  const lastUpdatedAt = Math.max(
    cacheRef.current.balanceFetchedAt ?? 0,
    cacheRef.current.stripeFetchedAt ?? 0,
    currentHistory?.fetchedAt ?? 0,
  ) || null;

  const attachBankAccount = useCallback(async (clabe: string) => {
    return attachDriverBankAccount({
      clabe,
      idempotencyKey: `wallet-bank-${Date.now()}`,
    });
  }, []);

  return {
    activeTab,
    dateFilter,
    setActiveTab,
    setDateFilter,
    walletBalance,
    stripeAccount,
    backupMethod,
    cashPolicy,
    transactions,
    balanceStatus,
    stripeStatus,
    historyStatus,
    balanceError,
    stripeError,
    historyError,
    hydrated,
    refreshing,
    loadingMore,
    hasMore: Boolean(currentHistory?.hasMore),
    lastUpdatedAt,
    refreshCurrent,
    refreshBalance,
    refreshStripe,
    loadHistory,
    loadMoreHistory,
    startStripeOnboarding,
    startBackupMethodSetup,
    confirmBackupMethodSetup,
    startBackupMethodSetupIntent,
    confirmBackupMethodSetupIntent,
    attachBankAccount,
  };
}
