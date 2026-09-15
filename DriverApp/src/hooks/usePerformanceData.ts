import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PerformanceSummary,
  PerformanceTrip,
  fetchPerformanceSummary,
  fetchPerformanceTripsPage,
} from '../services/performanceService';
import { submitDriverPassengerFeedback } from '../services/driverApiService';

export type PerformanceLoadStatus = 'idle' | 'loading' | 'refreshing' | 'success' | 'error';

export interface UsePerformanceDataOptions {
  ownerId: string | null;
  fromDate: string;
  toDate: string;
}

type PerformanceRange = Omit<UsePerformanceDataOptions, 'ownerId'>;

interface PerformanceCacheEntry {
  summary: PerformanceSummary | null;
  summaryFetchedAt: number | null;
  trips: PerformanceTrip[];
  historyFetchedAt: number | null;
  nextToken: string | null;
  hasMore: boolean;
}

const PERFORMANCE_CACHE_TTL_MS = 60_000;
const PERFORMANCE_CACHE_MAX_ENTRIES = 6;
const PERFORMANCE_REQUEST_TIMEOUT_MS = 7_000;
const rangeCache = new Map<string, PerformanceCacheEntry>();

const buildRangeKey = (ownerId: string, fromDate: string, toDate: string) =>
  `${ownerId}\u0000${fromDate}\u0000${toDate}`;

const emptyCacheEntry = (): PerformanceCacheEntry => ({
  summary: null,
  summaryFetchedAt: null,
  trips: [],
  historyFetchedAt: null,
  nextToken: null,
  hasMore: false,
});

const readCacheEntry = (key: string): PerformanceCacheEntry | null => {
  const entry = rangeCache.get(key);
  if (!entry) return null;
  rangeCache.delete(key);
  rangeCache.set(key, entry);
  return entry;
};

const updateCacheEntry = (
  key: string,
  patch: Partial<PerformanceCacheEntry>,
): PerformanceCacheEntry => {
  const next = { ...(rangeCache.get(key) ?? emptyCacheEntry()), ...patch };
  rangeCache.delete(key);
  rangeCache.set(key, next);
  while (rangeCache.size > PERFORMANCE_CACHE_MAX_ENTRIES) {
    const oldestKey = rangeCache.keys().next().value as string | undefined;
    if (oldestKey === undefined) break;
    rangeCache.delete(oldestKey);
  }
  return next;
};

const isFresh = (fetchedAt: number | null) =>
  fetchedAt !== null && Date.now() - fetchedAt >= 0 && Date.now() - fetchedAt < PERFORMANCE_CACHE_TTL_MS;

const isAbortError = (error: unknown) => {
  const candidate = error as { name?: string; message?: string } | null;
  return candidate?.name === 'AbortError' || candidate?.message?.toLowerCase().includes('abort') === true;
};

const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message.trim() ? error.message : fallback;

const runWithTimeout = async <T,>(controller: AbortController, request: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const timeoutError = new Error('La solicitud tardó demasiado. Intenta de nuevo.');
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(timeoutError);
      controller.abort();
    }, PERFORMANCE_REQUEST_TIMEOUT_MS);
  });

  try {
    return await Promise.race([request, timeout]);
  } catch (error) {
    if (timedOut) throw timeoutError;
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
};

const dedupeTrips = (current: PerformanceTrip[], additions: PerformanceTrip[]) => {
  const byId = new Map<string, PerformanceTrip>();
  current.forEach(trip => byId.set(trip.id, trip));
  additions.forEach(trip => {
    if (!byId.has(trip.id)) byId.set(trip.id, trip);
  });
  return Array.from(byId.values());
};

// Test-only reset for the module-level SWR cache.
export const __resetPerformanceCacheForTests = () => rangeCache.clear();

export function usePerformanceData({ ownerId, fromDate, toDate }: UsePerformanceDataOptions) {
  const normalizedOwnerId = ownerId?.trim() || null;
  const rangeKey = normalizedOwnerId
    ? buildRangeKey(normalizedOwnerId, fromDate, toDate)
    : null;
  const [summary, setSummary] = useState<PerformanceSummary | null>(null);
  const [trips, setTrips] = useState<PerformanceTrip[]>([]);
  const [summaryStatus, setSummaryStatus] = useState<PerformanceLoadStatus>('idle');
  const [historyStatus, setHistoryStatus] = useState<PerformanceLoadStatus>('idle');
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextToken, setNextToken] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const mountedRef = useRef(true);
  const rangeKeyRef = useRef(rangeKey);
  const summaryAbortRef = useRef<AbortController | null>(null);
  const historyAbortRef = useRef<AbortController | null>(null);
  const loadMoreAbortRef = useRef<AbortController | null>(null);
  const summaryRequestIdRef = useRef(0);
  const historyRequestIdRef = useRef(0);
  const loadMoreRequestIdRef = useRef(0);
  const loadingMoreRef = useRef(false);

  const requestSummary = useCallback(async (
    key: string,
    range: PerformanceRange,
  ): Promise<void> => {
    summaryAbortRef.current?.abort();
    const controller = new AbortController();
    summaryAbortRef.current = controller;
    const requestId = ++summaryRequestIdRef.current;
    const cached = readCacheEntry(key);

    if (mountedRef.current && rangeKeyRef.current === key) {
      setSummaryStatus(cached?.summary ? 'refreshing' : 'loading');
      setSummaryError(null);
    }

    try {
      const result = await runWithTimeout(controller, fetchPerformanceSummary({
        ...range,
        signal: controller.signal,
      }));
      if (
        !mountedRef.current
        || rangeKeyRef.current !== key
        || summaryRequestIdRef.current !== requestId
      ) return;

      updateCacheEntry(key, { summary: result, summaryFetchedAt: Date.now() });
      setSummary(result);
      setSummaryStatus('success');
      setSummaryError(null);
    } catch (error) {
      if (
        !mountedRef.current
        || rangeKeyRef.current !== key
        || summaryRequestIdRef.current !== requestId
        || isAbortError(error)
      ) return;
      setSummaryStatus('error');
      setSummaryError(getErrorMessage(error, 'No se pudo cargar el resumen de rendimiento.'));
    }
  }, []);

  const requestHistory = useCallback(async (
    key: string,
    range: PerformanceRange,
  ): Promise<void> => {
    historyAbortRef.current?.abort();
    loadMoreAbortRef.current?.abort();
    loadingMoreRef.current = false;
    ++loadMoreRequestIdRef.current;
    const controller = new AbortController();
    historyAbortRef.current = controller;
    const requestId = ++historyRequestIdRef.current;
    const cached = readCacheEntry(key);

    if (mountedRef.current && rangeKeyRef.current === key) {
      setLoadingMore(false);
      setLoadMoreError(null);
      setHistoryStatus(cached?.historyFetchedAt !== null && cached?.historyFetchedAt !== undefined
        ? 'refreshing'
        : 'loading');
      setHistoryError(null);
    }

    try {
      const page = await runWithTimeout(controller, fetchPerformanceTripsPage({
        ...range,
        signal: controller.signal,
      }));
      if (
        !mountedRef.current
        || rangeKeyRef.current !== key
        || historyRequestIdRef.current !== requestId
      ) return;

      const fetchedAt = Date.now();
      updateCacheEntry(key, {
        trips: page.items,
        historyFetchedAt: fetchedAt,
        nextToken: page.nextToken,
        hasMore: page.hasMore,
      });
      setTrips(page.items);
      setNextToken(page.nextToken);
      setHasMore(page.hasMore);
      setHistoryStatus('success');
      setHistoryError(null);
    } catch (error) {
      if (
        !mountedRef.current
        || rangeKeyRef.current !== key
        || historyRequestIdRef.current !== requestId
        || isAbortError(error)
      ) return;
      setHistoryStatus('error');
      setHistoryError(getErrorMessage(error, 'No se pudo cargar el historial de viajes.'));
    }
  }, []);

  useEffect(() => {
    rangeKeyRef.current = rangeKey;
    summaryAbortRef.current?.abort();
    historyAbortRef.current?.abort();
    loadMoreAbortRef.current?.abort();
    loadingMoreRef.current = false;
    ++summaryRequestIdRef.current;
    ++historyRequestIdRef.current;
    ++loadMoreRequestIdRef.current;

    const cached = rangeKey ? readCacheEntry(rangeKey) : null;
    setSummary(cached?.summary ?? null);
    setTrips(cached?.trips ?? []);
    setNextToken(cached?.nextToken ?? null);
    setHasMore(cached?.hasMore ?? false);
    setSummaryError(null);
    setHistoryError(null);
    setLoadMoreError(null);
    setLoadingMore(false);

    if (!rangeKey) {
      setSummaryStatus('idle');
      setHistoryStatus('idle');
      return () => {
        summaryAbortRef.current?.abort();
        historyAbortRef.current?.abort();
        loadMoreAbortRef.current?.abort();
      };
    }

    if (cached?.summary && isFresh(cached.summaryFetchedAt)) {
      setSummaryStatus('success');
    } else {
      requestSummary(rangeKey, { fromDate, toDate });
    }

    if (cached && isFresh(cached.historyFetchedAt)) {
      setHistoryStatus('success');
    } else {
      requestHistory(rangeKey, { fromDate, toDate });
    }

    return () => {
      summaryAbortRef.current?.abort();
      historyAbortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
    };
  }, [fromDate, rangeKey, requestHistory, requestSummary, toDate]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      summaryAbortRef.current?.abort();
      historyAbortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!normalizedOwnerId) return;
    const key = buildRangeKey(normalizedOwnerId, fromDate, toDate);
    await Promise.all([
      requestSummary(key, { fromDate, toDate }),
      requestHistory(key, { fromDate, toDate }),
    ]);
  }, [fromDate, normalizedOwnerId, requestHistory, requestSummary, toDate]);

  const retrySummary = useCallback(() => {
    if (!normalizedOwnerId) return Promise.resolve();
    const key = buildRangeKey(normalizedOwnerId, fromDate, toDate);
    return requestSummary(key, { fromDate, toDate });
  }, [fromDate, normalizedOwnerId, requestSummary, toDate]);

  const retryHistory = useCallback(() => {
    if (!normalizedOwnerId) return Promise.resolve();
    const key = buildRangeKey(normalizedOwnerId, fromDate, toDate);
    return requestHistory(key, { fromDate, toDate });
  }, [fromDate, normalizedOwnerId, requestHistory, toDate]);

  const loadMore = useCallback(async (): Promise<void> => {
    if (!normalizedOwnerId || loadingMoreRef.current || !hasMore || !nextToken) return;

    const key = buildRangeKey(normalizedOwnerId, fromDate, toDate);
    const requestId = ++loadMoreRequestIdRef.current;
    const controller = new AbortController();
    loadMoreAbortRef.current?.abort();
    loadMoreAbortRef.current = controller;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const page = await runWithTimeout(controller, fetchPerformanceTripsPage({
        fromDate,
        toDate,
        nextToken,
        signal: controller.signal,
      }));
      if (
        !mountedRef.current
        || rangeKeyRef.current !== key
        || loadMoreRequestIdRef.current !== requestId
      ) return;

      const cached = readCacheEntry(key) ?? emptyCacheEntry();
      const mergedTrips = dedupeTrips(cached.trips, page.items);
      updateCacheEntry(key, {
        trips: mergedTrips,
        historyFetchedAt: Date.now(),
        nextToken: page.nextToken,
        hasMore: page.hasMore,
      });
      setTrips(mergedTrips);
      setNextToken(page.nextToken);
      setHasMore(page.hasMore);
      setLoadMoreError(null);
    } catch (error) {
      if (
        !mountedRef.current
        || rangeKeyRef.current !== key
        || loadMoreRequestIdRef.current !== requestId
        || isAbortError(error)
      ) return;
      setLoadMoreError(getErrorMessage(error, 'No se pudieron cargar más viajes.'));
    } finally {
      if (mountedRef.current && loadMoreRequestIdRef.current === requestId) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [fromDate, hasMore, nextToken, normalizedOwnerId, toDate]);

  const submitPassengerFeedback = useCallback(async (params: {
    orderId: string;
    rating: number;
    comment?: string;
    idempotencyKey: string;
  }) => {
    return submitDriverPassengerFeedback(params);
  }, []);

  return {
    summary,
    trips,
    summaryStatus,
    historyStatus,
    summaryError,
    historyError,
    loadMoreError,
    loadingMore,
    hasMore,
    refresh,
    retrySummary,
    retryHistory,
    loadMore,
    submitPassengerFeedback,
  };
}
