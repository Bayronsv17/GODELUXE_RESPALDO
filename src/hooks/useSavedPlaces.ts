import { useCallback, useEffect, useRef, useState } from 'react';
import { listSavedPlaces } from '../services/amplifyDataService';
import type { SavedPlace } from '../services/amplifyDataService';

const FIRST_PAGE_CACHE_TTL_MS = 45 * 1000;

interface CachedResult {
  items: SavedPlace[];
  timestamp: number;
}

let cached: CachedResult | null = null;
let inFlight: Promise<SavedPlace[]> | null = null;

export const invalidateSavedPlacesCache = () => {
  cached = null;
};

const loadShared = async (): Promise<SavedPlace[]> => {
  if (cached && Date.now() - cached.timestamp < FIRST_PAGE_CACHE_TTL_MS) {
    return cached.items;
  }

  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const { items } = await listSavedPlaces(50, null);
      cached = { items, timestamp: Date.now() };
      return items;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
};

interface UseSavedPlacesOptions {
  enabled?: boolean;
}

export const useSavedPlaces = (options: UseSavedPlacesOptions = {}) => {
  const { enabled = true } = options;

  const [items, setItems] = useState<SavedPlace[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const requestSeq = useRef(0);

  const reload = useCallback(() => {
    invalidateSavedPlacesCache();
    requestSeq.current += 1;
    setReloadToken((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const mySeq = ++requestSeq.current;
    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);

    (async () => {
      try {
        const result = await loadShared();
        if (cancelled || mySeq !== requestSeq.current) return;
        setItems(result);
      } catch (err) {
        if (cancelled || mySeq !== requestSeq.current) return;
        if (__DEV__) console.warn('[GDX] useSavedPlaces load error:', err);
        setItems([]);
        setErrorMessage('No pudimos cargar tus lugares guardados.');
      } finally {
        if (!cancelled && mySeq === requestSeq.current) setIsLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [enabled, reloadToken]);

  return { items, isLoading, errorMessage, reload };
};
