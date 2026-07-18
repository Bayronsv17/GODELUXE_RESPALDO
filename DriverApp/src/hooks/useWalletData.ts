import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useTranslation } from 'react-i18next';
import { fetchCompletedOrdersPage } from '../services/amplifyDataService';
import { getAuthBearerToken } from '../services/authService';
import {
  StripeConnectAccount,
  WalletBalance,
  WalletTransaction,
  canLoadPayoutHistory,
  fetchStripeAccount,
  fetchStripeTransactions,
  fetchWalletBalance,
  fetchWalletTripsPage,
  getUserIdFromToken,
  orderToWalletTransaction,
  subscribeToPayoutUpdates,
  subscribeToProviderStripeUpdates,
} from '../services/walletService';
import {
  WALLET_CACHE_TTL_MS,
  WalletCacheSnapshot,
  WalletDateFilter,
  WalletHistoryCacheEntry,
  WalletTabType,
  getWalletHistoryQueryKey,
  readWalletCacheSnapshot,
  writeWalletCacheSnapshot,
} from '../store/useWalletStore';

export type WalletLoadStatus = 'idle' | 'loading' | 'refreshing' | 'success' | 'error';

const PAGE_SIZE = 10;
const QUERY_LIMIT = PAGE_SIZE + 1;
const REQUEST_TIMEOUT_MS = 7000;
const STRIPE_TTL_MS = 5 * 60 * 1000;

const isAbortError = (error: unknown) =>
  error instanceof Error && (error.name === 'AbortError' || error.message.toLowerCase().includes('abort'));

const isFresh = (timestamp: number | null | undefined, ttl = WALLET_CACHE_TTL_MS) =>
  Boolean(timestamp && Date.now() - timestamp < ttl);

export const getWalletFilterFromDate = (filter: WalletDateFilter): string | undefined => {
  if (filter === 'ALL') return undefined;

  const date = new Date();
  if (filter === 'WEEK') date.setDate(date.getDate() - 6);
  if (filter === 'MONTH') date.setDate(date.getDate() - 29);
  date.setHours(0, 0, 0, 0);
  return date.toISOString();
};

const mergeTransactions = (items: WalletTransaction[]) => {
  const unique = new Map<string, WalletTransaction>();
  items.forEach(item => unique.set(`${item.type}:${item.id}`, item));
  return Array.from(unique.values()).sort((a, b) =>
    new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
  );
};

const tripToTransaction = (order: any) => orderToWalletTransaction({
  id: order.id,
  fareTotal: order.fareTotal,
  createdAt: order.createdAt ?? null,
  originAddress: order.originAddress ?? null,
  destAddress: order.destAddress ?? null,
  status: order.status ?? 'COMPLETED',
  paymentIntentId: order.paymentIntentId,
  paymentStatus: order.paymentStatus,
  paymentProvider: order.paymentProvider,
});

const splitTransactions = (items: WalletTransaction[], existingIds = new Set<string>()) => {
  const unique = items.filter(item => item?.id && !existingIds.has(item.id));
  return {
    visible: unique.slice(0, PAGE_SIZE),
    buffer: unique.slice(PAGE_SIZE),
  };
};

const initialCache = (): Omit<WalletCacheSnapshot, 'version' | 'ownerId'> => ({
  walletBalance: null,
  balanceFetchedAt: null,
  stripeAccount: null,
  historyByQuery: {},
  activeTab: 'TRIPS',
  dateFilter: 'ALL',
  fetchedAt: 0,
  stripeFetchedAt: null,
});

interface UseWalletDataOptions {
  driverToken?: string;
  resolvedCarId: string | null;
  setAllOrdersCache: (orders: any[]) => void;
  onPayoutEvent?: (payout: any) => void;
}

export function useWalletData({
  driverToken,
  resolvedCarId,
  setAllOrdersCache,
  onPayoutEvent,
}: UseWalletDataOptions) {
  const { t } = useTranslation();
  const [activeTab, setActiveTabState] = useState<WalletTabType>('TRIPS');
  const [dateFilter, setDateFilterState] = useState<WalletDateFilter>('ALL');
  const [walletBalance, setWalletBalance] = useState<WalletBalance | null>(null);
  const [stripeAccount, setStripeAccount] = useState<StripeConnectAccount | null>(null);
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
  const ownerIdRef = useRef<string | null>(null);
  const cacheRef = useRef(initialCache());
  const activeTabRef = useRef(activeTab);
  const dateFilterRef = useRef(dateFilter);
  const balanceAbortRef = useRef<AbortController | null>(null);
  const stripeAbortRef = useRef<AbortController | null>(null);
  const historyAbortRef = useRef<AbortController | null>(null);
  const balanceRequestRef = useRef(0);
  const stripeRequestRef = useRef(0);
  const historyRequestRef = useRef(0);

  const currentQueryKey = getWalletHistoryQueryKey(activeTab, dateFilter);
  const currentHistory = histories[currentQueryKey];
  const transactions = currentHistory?.items ?? [];
  const historyStatus = historyStatuses[currentQueryKey] ?? 'idle';
  const historyError = historyErrors[currentQueryKey] ?? null;

  const persistCache = useCallback(() => {
    const ownerId = ownerIdRef.current;
    if (!ownerId) return Promise.resolve();
    return writeWalletCacheSnapshot(ownerId, cacheRef.current);
  }, []);

  const patchCache = useCallback((patch: Partial<Omit<WalletCacheSnapshot, 'version' | 'ownerId'>>) => {
    cacheRef.current = { ...cacheRef.current, ...patch };
    return persistCache();
  }, [persistCache]);

  const resolveOwnerId = useCallback(async (token?: string | null) => {
    if (driverToken) return driverToken;
    if (token) {
      const userId = getUserIdFromToken(token);
      if (userId) return userId;
    }
    const sessionToken = await getAuthBearerToken();
    return (sessionToken && getUserIdFromToken(sessionToken)) || resolvedCarId;
  }, [driverToken, resolvedCarId]);

  const getToken = useCallback(async () => (await getAuthBearerToken()) || driverToken, [driverToken]);

  const runTimed = useCallback(async <T,>(
    request: Promise<T>,
    controller: AbortController,
    label: string,
  ): Promise<T> => {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      return await request;
    } catch (error) {
      if (timedOut) throw new Error(t('wallet.requestTimedOut', '{{label}} took too long.', { label }));
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }, [t]);

  const refreshBalance = useCallback(async (force = false) => {
    const cachedAt = cacheRef.current.balanceFetchedAt;
    if (!force && isFresh(cachedAt)) return cacheRef.current.walletBalance;

    balanceAbortRef.current?.abort();
    const controller = new AbortController();
    balanceAbortRef.current = controller;
    const requestId = ++balanceRequestRef.current;
    const hasData = Boolean(cacheRef.current.walletBalance);
    setBalanceStatus(hasData ? 'refreshing' : 'loading');
    setBalanceError(null);

    try {
      const token = await getToken();
      if (!token) throw new Error(t('wallet.sessionMissing', 'No active session was found to check the balance.'));
      const balance = await runTimed(
        fetchWalletBalance(token, { signal: controller.signal }),
        controller,
        t('wallet.balanceLoadLabel', 'Wallet balance'),
      );
      if (!mountedRef.current || requestId !== balanceRequestRef.current) return balance;

      const fetchedAt = Date.now();
      setWalletBalance(balance);
      setBalanceStatus('success');
      await patchCache({ walletBalance: balance, balanceFetchedAt: fetchedAt, fetchedAt });
      return balance;
    } catch (error) {
      if (!mountedRef.current || requestId !== balanceRequestRef.current || isAbortError(error)) return null;
      setBalanceStatus('error');
      setBalanceError(error instanceof Error ? error.message : t('wallet.balanceUpdateError', 'Could not update balance.'));
      return null;
    }
  }, [getToken, patchCache, runTimed, t]);

  const refreshStripe = useCallback(async (force = false) => {
    const cachedAt = cacheRef.current.stripeFetchedAt;
    if (!force && isFresh(cachedAt, STRIPE_TTL_MS)) return cacheRef.current.stripeAccount;

    stripeAbortRef.current?.abort();
    const controller = new AbortController();
    stripeAbortRef.current = controller;
    const requestId = ++stripeRequestRef.current;
    const hasResolvedData = Boolean(cachedAt);
    setStripeStatus(hasResolvedData ? 'refreshing' : 'loading');
    setStripeError(null);

    try {
      const token = await getToken();
      if (!token) throw new Error(t('wallet.sessionMissing', 'No active session was found.'));
      const account = await runTimed(
        fetchStripeAccount(token, { signal: controller.signal }),
        controller,
        t('wallet.stripeAccountLabel', 'Stripe account'),
      );
      if (!mountedRef.current || requestId !== stripeRequestRef.current) return account;

      const fetchedAt = Date.now();
      setStripeAccount(account);
      setStripeStatus('success');
      await patchCache({ stripeAccount: account, stripeFetchedAt: fetchedAt, fetchedAt });
      return account;
    } catch (error) {
      if (!mountedRef.current || requestId !== stripeRequestRef.current || isAbortError(error)) return null;
      setStripeStatus('error');
      setStripeError(error instanceof Error ? error.message : t('wallet.stripeUpdateError', 'Could not update Stripe Connect.'));
      return null;
    }
  }, [getToken, patchCache, runTimed, t]);

  const commitHistory = useCallback(async (key: string, entry: WalletHistoryCacheEntry) => {
    const nextHistories = { ...cacheRef.current.historyByQuery, [key]: entry };
    cacheRef.current = {
      ...cacheRef.current,
      historyByQuery: nextHistories,
      fetchedAt: entry.fetchedAt,
    };
    if (mountedRef.current) setHistories(nextHistories);
    await persistCache();
  }, [persistCache]);

  const loadHistory = useCallback(async (
    tab: WalletTabType,
    filter: WalletDateFilter,
    force = false,
  ) => {
    const key = getWalletHistoryQueryKey(tab, filter);
    const cached = cacheRef.current.historyByQuery[key];
    if (!force && cached && isFresh(cached.fetchedAt)) return cached;

    if (tab === 'PAYOUTS') {
      const stripeKnown = Boolean(cacheRef.current.stripeFetchedAt);
      if (!stripeKnown) return null;
      if (!canLoadPayoutHistory(cacheRef.current.stripeAccount)) {
        const entry: WalletHistoryCacheEntry = {
          items: [], nextToken: null, bufferedItems: [], hasMore: false, fetchedAt: Date.now(),
        };
        setHistoryStatuses(previous => ({ ...previous, [key]: 'success' }));
        setHistoryErrors(previous => ({ ...previous, [key]: null }));
        await commitHistory(key, entry);
        return entry;
      }
    }

    historyAbortRef.current?.abort();
    const controller = new AbortController();
    historyAbortRef.current = controller;
    const requestId = ++historyRequestRef.current;
    setHistoryStatuses(previous => ({ ...previous, [key]: cached?.items.length ? 'refreshing' : 'loading' }));
    setHistoryErrors(previous => ({ ...previous, [key]: null }));

    try {
      const token = await getToken();
      const fromDate = getWalletFilterFromDate(filter);
      let pageItems: WalletTransaction[] = [];
      let nextToken: string | null = null;
      let hasMore = false;

      if (tab === 'TRIPS') {
        let loaded = false;
        let restError: unknown;

        if (token) {
          try {
            const page = await runTimed(
              fetchWalletTripsPage(token, { limit: QUERY_LIMIT, fromDate, signal: controller.signal }),
              controller,
              t('wallet.tripHistoryLoadLabel', 'Trip history'),
            );
            pageItems = page.items.map(tripToTransaction);
            nextToken = page.nextToken;
            hasMore = page.hasMore;
            loaded = true;
          } catch (error) {
            if (isAbortError(error)) throw error;
            restError = error;
          }
        }

        if (!loaded && resolvedCarId) {
          const page = await fetchCompletedOrdersPage({
            carId: resolvedCarId,
            limit: QUERY_LIMIT,
            fromDate: fromDate ?? '1970-01-01T00:00:00.000Z',
            nextToken: null,
          });
          pageItems = page.items.map(tripToTransaction);
          nextToken = page.nextToken;
          hasMore = Boolean(page.nextToken);
          setAllOrdersCache(page.items);
          loaded = true;
        }

        if (!loaded) {
          throw restError || new Error(t('wallet.historyUnavailable', 'Could not load your movements.'));
        }
      } else {
        if (!token) throw new Error(t('wallet.sessionMissing', 'No active session was found.'));
        const page = await runTimed(
          fetchStripeTransactions(token, { limit: QUERY_LIMIT, fromDate, signal: controller.signal }),
          controller,
          t('wallet.payoutLoadLabel', 'Payouts'),
        );
        pageItems = page.items;
        nextToken = page.nextToken;
        hasMore = page.hasMore;
      }

      if (!mountedRef.current || requestId !== historyRequestRef.current) return null;
      const split = splitTransactions(pageItems);
      const entry: WalletHistoryCacheEntry = {
        items: split.visible,
        bufferedItems: split.buffer,
        nextToken,
        hasMore: split.buffer.length > 0 || hasMore,
        fetchedAt: Date.now(),
      };
      setHistoryStatuses(previous => ({ ...previous, [key]: 'success' }));
      await commitHistory(key, entry);
      return entry;
    } catch (error) {
      if (!mountedRef.current || requestId !== historyRequestRef.current || isAbortError(error)) return null;
      setHistoryStatuses(previous => ({ ...previous, [key]: 'error' }));
      setHistoryErrors(previous => ({
        ...previous,
        [key]: error instanceof Error ? error.message : t('wallet.historyUnavailable', 'Could not load your movements.'),
      }));
      return null;
    }
  }, [commitHistory, getToken, resolvedCarId, runTimed, setAllOrdersCache, t]);

  const loadMoreHistory = useCallback(async () => {
    const key = getWalletHistoryQueryKey(activeTabRef.current, dateFilterRef.current);
    const entry = cacheRef.current.historyByQuery[key];
    if (!entry || loadingMore || !entry.hasMore) return;

    setLoadingMore(true);
    try {
      const loadedIds = new Set(entry.items.map(item => item.id));
      let additions = entry.bufferedItems.filter(item => !loadedIds.has(item.id));
      let nextBuffer: WalletTransaction[] = [];
      let nextToken = entry.nextToken;
      let hasMore = Boolean(nextToken);
      const tab = activeTabRef.current;
      const filter = dateFilterRef.current;
      const token = await getToken();

      if (additions.length < PAGE_SIZE && nextToken) {
        const controller = new AbortController();
        const fromDate = getWalletFilterFromDate(filter);
        if (tab === 'TRIPS') {
          if (token) {
            const page = await runTimed(
              fetchWalletTripsPage(token, { limit: QUERY_LIMIT, fromDate, nextToken, signal: controller.signal }),
              controller,
              t('wallet.loadingMoreTrips', 'Loading more trips...'),
            );
            const split = splitTransactions(page.items.map(tripToTransaction), loadedIds);
            const slots = PAGE_SIZE - additions.length;
            additions = [...additions, ...split.visible.slice(0, slots)];
            nextBuffer = [...split.visible.slice(slots), ...split.buffer];
            nextToken = page.nextToken;
            hasMore = nextBuffer.length > 0 || page.hasMore;
          } else if (resolvedCarId) {
            const page = await fetchCompletedOrdersPage({
              carId: resolvedCarId,
              limit: QUERY_LIMIT,
              fromDate: fromDate ?? '1970-01-01T00:00:00.000Z',
              nextToken,
            });
            const split = splitTransactions(page.items.map(tripToTransaction), loadedIds);
            const slots = PAGE_SIZE - additions.length;
            additions = [...additions, ...split.visible.slice(0, slots)];
            nextBuffer = [...split.visible.slice(slots), ...split.buffer];
            nextToken = page.nextToken;
            hasMore = nextBuffer.length > 0 || Boolean(page.nextToken);
          }
        } else if (token) {
          const page = await runTimed(
            fetchStripeTransactions(token, { limit: QUERY_LIMIT, fromDate, startingAfter: nextToken, signal: controller.signal }),
            controller,
            t('wallet.loadingMorePayouts', 'Loading more deposits...'),
          );
          const split = splitTransactions(page.items, loadedIds);
          const slots = PAGE_SIZE - additions.length;
          additions = [...additions, ...split.visible.slice(0, slots)];
          nextBuffer = [...split.visible.slice(slots), ...split.buffer];
          nextToken = page.nextToken;
          hasMore = nextBuffer.length > 0 || page.hasMore;
        }
      } else {
        hasMore = Boolean(nextBuffer.length || nextToken);
      }

      await commitHistory(key, {
        items: mergeTransactions([...entry.items, ...additions]),
        bufferedItems: nextBuffer,
        nextToken,
        hasMore,
        fetchedAt: Date.now(),
      });
    } catch (error) {
      if (!isAbortError(error)) {
        setHistoryErrors(previous => ({
          ...previous,
          [key]: t('wallet.loadMoreError', 'Could not load more movements.'),
        }));
      }
    } finally {
      if (mountedRef.current) setLoadingMore(false);
    }
  }, [commitHistory, getToken, loadingMore, resolvedCarId, runTimed, t]);

  const setActiveTab = useCallback((tab: WalletTabType) => {
    activeTabRef.current = tab;
    setActiveTabState(tab);
    patchCache({ activeTab: tab }).catch(() => undefined);
  }, [patchCache]);

  const setDateFilter = useCallback((filter: WalletDateFilter) => {
    dateFilterRef.current = filter;
    setDateFilterState(filter);
    patchCache({ dateFilter: filter }).catch(() => undefined);
  }, [patchCache]);

  const refreshCurrent = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    const tab = activeTabRef.current;
    const filter = dateFilterRef.current;
    try {
      await Promise.all([
        refreshBalance(true),
        refreshStripe(true),
        loadHistory(tab, filter, true),
      ]);
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  }, [loadHistory, refreshBalance, refreshStripe, refreshing]);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    const hydrate = async () => {
      const ownerId = await resolveOwnerId();
      if (cancelled) return;
      ownerIdRef.current = ownerId;
      const snapshot = ownerId ? await readWalletCacheSnapshot(ownerId) : null;
      if (cancelled) return;

      if (snapshot) {
        cacheRef.current = {
          walletBalance: snapshot.walletBalance,
          balanceFetchedAt: snapshot.balanceFetchedAt,
          stripeAccount: snapshot.stripeAccount,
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
        setHistories(snapshot.historyByQuery);
        setActiveTabState(snapshot.activeTab);
        setDateFilterState(snapshot.dateFilter);
        if (snapshot.walletBalance) setBalanceStatus('success');
        if (snapshot.stripeFetchedAt) setStripeStatus('success');
        const statuses: Record<string, WalletLoadStatus> = {};
        Object.keys(snapshot.historyByQuery).forEach(key => { statuses[key] = 'success'; });
        setHistoryStatuses(statuses);
      }
      setHydrated(true);
    };

    hydrate().catch(() => setHydrated(true));
    return () => {
      cancelled = true;
      mountedRef.current = false;
      balanceAbortRef.current?.abort();
      stripeAbortRef.current?.abort();
      historyAbortRef.current?.abort();
    };
  }, [resolveOwnerId]);

  useEffect(() => {
    if (!hydrated) return;
    refreshBalance(false);
    refreshStripe(false).then(() => {
      if (activeTabRef.current === 'PAYOUTS') {
        loadHistory('PAYOUTS', dateFilterRef.current, false);
      }
    });
  }, [hydrated, loadHistory, refreshBalance, refreshStripe]);

  useEffect(() => {
    if (!hydrated) return;
    if (activeTab === 'PAYOUTS' && !cacheRef.current.stripeFetchedAt) return;
    loadHistory(activeTab, dateFilter, false);
  }, [activeTab, dateFilter, hydrated, loadHistory]);

  useEffect(() => {
    if (!hydrated) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      refreshBalance(false);
      refreshStripe(false);
      loadHistory(activeTabRef.current, dateFilterRef.current, false);
    });
    return () => subscription.remove();
  }, [hydrated, loadHistory, refreshBalance, refreshStripe]);

  useEffect(() => {
    let unsubscribePayout: (() => void) | undefined;
    let unsubscribeProvider: (() => void) | undefined;

    const subscribe = async () => {
      const token = await getToken();
      if (!token || !mountedRef.current) return;
      const userId = getUserIdFromToken(token);
      if (!userId) return;

      unsubscribePayout = subscribeToPayoutUpdates(userId, payout => {
        onPayoutEvent?.(payout);
        refreshBalance(true);
        const key = getWalletHistoryQueryKey('PAYOUTS', dateFilterRef.current);
        const cached = cacheRef.current.historyByQuery[key];
        if (cached) {
          cacheRef.current = {
            ...cacheRef.current,
            historyByQuery: {
              ...cacheRef.current.historyByQuery,
              [key]: { ...cached, fetchedAt: 0 },
            },
          };
        }
        if (activeTabRef.current === 'PAYOUTS') loadHistory('PAYOUTS', dateFilterRef.current, true);
      });
      unsubscribeProvider = subscribeToProviderStripeUpdates(userId, () => refreshStripe(true));
    };

    subscribe();
    return () => {
      unsubscribePayout?.();
      unsubscribeProvider?.();
    };
  }, [getToken, loadHistory, onPayoutEvent, refreshBalance, refreshStripe]);

  const lastUpdatedAt = Math.max(
    cacheRef.current.balanceFetchedAt || 0,
    cacheRef.current.stripeFetchedAt || 0,
    currentHistory?.fetchedAt || 0,
  ) || null;

  return {
    activeTab,
    dateFilter,
    setActiveTab,
    setDateFilter,
    walletBalance,
    stripeAccount,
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
  };
}
