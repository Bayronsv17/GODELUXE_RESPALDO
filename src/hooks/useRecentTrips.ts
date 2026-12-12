import { useCallback, useEffect, useRef, useState } from 'react';
import { listAllUserOrders, listUserOrdersPage } from '../services/amplifyDataService';
import { useRefreshStore } from '../store/useRefreshStore';
import type { Order, OrderStatus } from '../services/amplifyDataService';

export interface TripCoords {
  latitude: number;
  longitude: number;
  displayName: string;
  formattedAddress: string;
}

export interface RecentItem {
  id: string;
  title: string;
  subtitle: string;
  distance: string;
  status: RecentTripStatus;
  statusLabel: string;
  dateLabel: string;
  sortTimestamp: string;
  passengerRating: number | null;
  tipAmount: number | null;
  originCoords: TripCoords;
  destCoords: TripCoords;
}

export type RecentTripStatus = OrderStatus | 'UNKNOWN';

type UseRecentTripsMode = 'full' | 'compact';

interface UseRecentTripsOptions {
  mode?: UseRecentTripsMode;
  limit?: number;
  skipTripLookup?: boolean;
}

type OrderWithMetadata = Order & {
  createdAt?: string | null;
  updatedAt?: string | null;
  passengerRating?: number | null;
  passengerReviewedAt?: string | null;
};

const PAGE_SIZE = 8;
const FIRST_PAGE_CACHE_TTL_MS = 45 * 1000;

interface CachedFirstPage {
  items: RecentItem[];
  hasMore: boolean;
  nextToken: string | null;
  timestamp: number;
}

let cachedFirstPage: CachedFirstPage | null = null;
let inFlightFirstPage: Promise<{ items: RecentItem[]; hasMore: boolean; nextToken: string | null }> | null = null;

const invalidateFirstPageCache = () => {
  cachedFirstPage = null;
};

export { invalidateFirstPageCache };

// ---------------------------------------------------------------------------
// Helpers puros (sin estado) — viven a nivel de módulo para evitar
// recreaciones en cada render y poder referenciarlos desde useEffect sin
// warnings de dependencias.
// ---------------------------------------------------------------------------
const formatCoordinateLabel = (lat: number, lng: number): string =>
  `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

const formatTripDate = (value: string | null | undefined): string => {
  if (!value) return 'Fecha no disponible';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Fecha no disponible';

  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const day = date.getDate();
  const month = months[date.getMonth()];
  const hours = `${date.getHours()}`.padStart(2, '0');
  const minutes = `${date.getMinutes()}`.padStart(2, '0');

  return `${day} ${month}, ${hours}:${minutes}`;
};

const normalizeStatus = (status: string | null | undefined): RecentTripStatus => {
  const normalizedStatus = status?.trim().toUpperCase();

  switch (normalizedStatus) {
    case 'SCHEDULED':
    case 'PENDING':
    case 'ACCEPTED':
    case 'ARRIVED':
    case 'IN_PROGRESS':
    case 'COMPLETED':
    case 'CANCELLED':
      return normalizedStatus;
    default:
      return 'UNKNOWN';
  }
};

const getStatusLabel = (status: RecentTripStatus): string => {
  switch (status) {
    case 'SCHEDULED':
      return 'Programado';
    case 'PENDING':
      return 'Buscando conductor';
    case 'ACCEPTED':
      return 'Conductor asignado';
    case 'ARRIVED':
      return 'Conductor llegó';
    case 'IN_PROGRESS':
      return 'Viaje en curso';
    case 'COMPLETED':
      return 'Finalizado';
    case 'CANCELLED':
      return 'Cancelado';
    default:
      return 'Sin estado';
  }
};

const getOrderSortTimestamp = (order: OrderWithMetadata): number => {
  const raw = order.createdAtKey ?? order.createdAt ?? '';
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
};

const sortOrdersByRecent = (orders: OrderWithMetadata[]): OrderWithMetadata[] =>
  [...orders].sort((a, b) => {
    const tsDelta = getOrderSortTimestamp(b) - getOrderSortTimestamp(a);
    if (tsDelta !== 0) return tsDelta;
    return (a.id ?? '').localeCompare(b.id ?? '');
  });

const enrichOrders = (orders: OrderWithMetadata[]): RecentItem[] => {
  if (!orders.length) return [];
  return orders.map((order): RecentItem => {
    const originLabel =
      order.originDisplayName
      ?? order.originAddress
      ?? formatCoordinateLabel(order.originLatitude, order.originLongitude);
    const originAddr = order.originAddress ?? originLabel;

    const destTitle =
      order.destDisplayName
      ?? (order.destAddress?.split(',')[0]?.trim())
      ?? formatCoordinateLabel(order.destLatitude, order.destLongitude);
    const destSubtitle = order.destAddress ?? formatCoordinateLabel(order.destLatitude, order.destLongitude);

    const status = normalizeStatus(order.status);
    return {
      id: order.id,
      title: destTitle,
      subtitle: destSubtitle,
      distance: '',
      status,
      statusLabel: getStatusLabel(status),
      dateLabel: formatTripDate(order.createdAt ?? order.updatedAt ?? null),
      sortTimestamp: new Date(getOrderSortTimestamp(order)).toISOString(),
      passengerRating: order.passengerRating ?? null,
      tipAmount: order.tipAmount ?? null,
      originCoords: {
        latitude: order.originLatitude,
        longitude: order.originLongitude,
        displayName: originLabel,
        formattedAddress: originAddr,
      },
      destCoords: {
        latitude: order.destLatitude,
        longitude: order.destLongitude,
        displayName: destTitle,
        formattedAddress: destSubtitle,
      },
    };
  });
};

const sortRecentItems = (items: RecentItem[]): RecentItem[] =>
  [...items].sort((a, b) => {
    const tsA = Date.parse(a.sortTimestamp);
    const tsB = Date.parse(b.sortTimestamp);
    const tsDelta = (Number.isFinite(tsB) ? tsB : 0) - (Number.isFinite(tsA) ? tsA : 0);
    if (tsDelta !== 0) return tsDelta;
    return (a.id ?? '').localeCompare(b.id ?? '');
  });

// ---------------------------------------------------------------------------
// Loader compartido: deduplica requests en vuelo entre TODAS las instancias
// del hook (HomeScreen, DestinationSearch, ServiceHistoryScreen) y reusa la
// primera página cacheada por 45s.
//
// Por qué `listAllUserOrders` en vez de `listUserOrdersPage(PAGE_SIZE)`:
// el backend desplegado no tiene el GSI `ordersByUserIdAndCreatedAt` con
// sort key (solo `ordersByUserId` sin sort key ni `listOrders` ordenado), así
// que pedir UNA sola página de `listOrders` con filter por userId devuelve
// items en orden arbitrario de Scan. El viaje más reciente puede caer en
// cualquier página y no aparecer en la primera. Traemos hasta 5 páginas
// (≈250 items) y los ordenamos client-side para garantizar que el primer
// item del historial es el viaje más reciente del usuario.
// ---------------------------------------------------------------------------
const MAX_PAGES_FOR_HISTORY = 5;

const loadFirstPageShared = async (
  limit: number,
  opts: { bypassCache?: boolean } = {},
): Promise<{ items: RecentItem[]; hasMore: boolean; nextToken: string | null }> => {
  if (
    !opts.bypassCache
    && cachedFirstPage
    && Date.now() - cachedFirstPage.timestamp < FIRST_PAGE_CACHE_TTL_MS
  ) {
    return {
      items: cachedFirstPage.items.slice(0, limit),
      hasMore: cachedFirstPage.hasMore,
      nextToken: cachedFirstPage.nextToken,
    };
  }

  if (inFlightFirstPage) {
    const result = await inFlightFirstPage;
    return { items: result.items.slice(0, limit), hasMore: result.hasMore, nextToken: result.nextToken };
  }

  inFlightFirstPage = (async () => {
    try {
      const allOrders = await listAllUserOrders({ maxPages: MAX_PAGES_FOR_HISTORY });
      const sorted = sortOrdersByRecent(allOrders as OrderWithMetadata[]);
      const enriched = enrichOrders(sorted);
      const hasMore = enriched.length > limit || allOrders.length >= MAX_PAGES_FOR_HISTORY * 50;
      cachedFirstPage = { items: enriched, hasMore, nextToken: null, timestamp: Date.now() };
      return { items: enriched, hasMore, nextToken: null };
    } finally {
      inFlightFirstPage = null;
    }
  })();

  const result = await inFlightFirstPage;
  return { items: result.items.slice(0, limit), hasMore: result.hasMore, nextToken: result.nextToken };
};

export const useRecentTrips = (options: UseRecentTripsOptions = {}) => {
  const mode: UseRecentTripsMode = options.mode ?? 'full';
  const compactLimit = Math.max(1, options.limit ?? 4);

  const [recentItems, setRecentItems] = useState<RecentItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [nextToken, setNextToken] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const refreshToken = useRefreshStore((s) => s.refreshToken);
  const requestSeq = useRef(0);
  const loadMoreSeq = useRef(0);

  const reload = useCallback(() => {
    invalidateFirstPageCache();
    setNextToken(null);
    setRecentItems([]);
    setHasMore(false);
    setIsLoadingMore(false);
    requestSeq.current += 1;
    loadMoreSeq.current += 1;
    setReloadToken((v) => v + 1);
  }, []);

  useEffect(() => {
    const mySeq = ++requestSeq.current;
    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);

    (async () => {
      try {
        const limit = mode === 'compact' ? compactLimit : PAGE_SIZE;
        const { items, hasMore: more, nextToken: token } = await loadFirstPageShared(limit, {
          bypassCache: reloadToken > 0 || refreshToken > 0,
        });
        if (cancelled || mySeq !== requestSeq.current) return;
        setRecentItems(sortRecentItems(items));
        setHasMore(more);
        setNextToken(token);
      } catch (err) {
        if (__DEV__) console.warn('[GDX] useRecentTrips load error:', err);
        if (cancelled || mySeq !== requestSeq.current) return;
        setRecentItems([]);
        setErrorMessage('No pudimos cargar tu historial por ahora.');
      } finally {
        if (!cancelled && mySeq === requestSeq.current) setIsLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [reloadToken, refreshToken, mode, compactLimit]);

  const loadMore = useCallback(async () => {
    if (!hasMore || isLoadingMore) return;
    const mySeq = ++loadMoreSeq.current;
    setIsLoadingMore(true);
    try {
      // Si ya tenemos un nextToken del backend (cargado por una versión
      // anterior del hook o por la página inicial en el edge case de
      // nextToken != null), respetarlo.
      if (nextToken) {
        const { items, nextToken: newToken } = await listUserOrdersPage(PAGE_SIZE, nextToken);
        if (mySeq !== loadMoreSeq.current) return;
        if (!items.length) {
          setHasMore(false);
          return;
        }
        const sorted = sortOrdersByRecent(items as OrderWithMetadata[]);
        const enriched = enrichOrders(sorted);
        setRecentItems((prev) => {
          const known = new Set(prev.map((it) => it.id));
          const uniqueNext = enriched.filter((it) => !known.has(it.id));
          if (!uniqueNext.length) return prev;
          return sortRecentItems([...prev, ...uniqueNext]);
        });
        setNextToken(newToken);
        setHasMore(newToken != null);
        return;
      }

      // Camino principal (post-fix): cargamos hasta 5 páginas al inicio y
      // las guardamos en caché. `loadMore` simplemente muestra el siguiente
      // bloque de la lista cacheada.
      const cached = cachedFirstPage;
      if (cached) {
        setRecentItems((prev) => {
          const knownCount = prev.length;
          const nextSlice = cached.items.slice(knownCount, knownCount + PAGE_SIZE);
          if (!nextSlice.length) {
            setHasMore(false);
            return prev;
          }
          setHasMore(knownCount + nextSlice.length < cached.items.length);
          return sortRecentItems([...prev, ...nextSlice]);
        });
      }
    } catch {
    } finally {
      if (mySeq === loadMoreSeq.current) setIsLoadingMore(false);
    }
  }, [hasMore, isLoadingMore, nextToken]);

  return { recentItems, isLoading, isLoadingMore, hasMore, errorMessage, reload, loadMore };
};
