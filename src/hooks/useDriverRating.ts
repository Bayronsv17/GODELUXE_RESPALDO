import { useCallback, useEffect, useRef, useState } from 'react';
import { getDriverRating } from '../services/driverRatingService';

export type DriverRatingStatus = 'idle' | 'loading' | 'success' | 'error';

export interface UseDriverRatingOptions {
  /** Solo consulta cuando el viaje ya tiene conductor asignado. */
  enabled?: boolean;
}

export interface UseDriverRatingResult {
  status: DriverRatingStatus;
  rating: number | null;
  ratingCount: number;
  reload: () => void;
}

export const useDriverRating = (
  orderId: string | null | undefined,
  options: UseDriverRatingOptions = {},
): UseDriverRatingResult => {
  const enabled = options.enabled ?? true;
  const normalizedOrderId = orderId?.trim() ?? '';
  const [status, setStatus] = useState<DriverRatingStatus>('idle');
  const [rating, setRating] = useState<number | null>(null);
  const [ratingCount, setRatingCount] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!enabled || !normalizedOrderId) {
      requestIdRef.current += 1;
      setStatus('idle');
      setRating(null);
      setRatingCount(0);
      return undefined;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const abortController = new AbortController();

    setStatus('loading');
    setRating(null);
    setRatingCount(0);

    getDriverRating(normalizedOrderId, { signal: abortController.signal })
      .then((summary) => {
        if (requestId !== requestIdRef.current) return;
        setRating(summary.rating);
        setRatingCount(summary.ratingCount);
        setStatus('success');
      })
      .catch(() => {
        if (requestId !== requestIdRef.current || abortController.signal.aborted) return;
        setRating(null);
        setRatingCount(0);
        setStatus('error');
      });

    return () => {
      abortController.abort();
    };
  }, [enabled, normalizedOrderId, reloadToken]);

  const reload = useCallback(() => {
    setReloadToken((token) => token + 1);
  }, []);

  return { status, rating, ratingCount, reload };
};

export default useDriverRating;
