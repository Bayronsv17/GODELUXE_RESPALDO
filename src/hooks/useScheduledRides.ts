import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  listAllUserOrders,
  subscribeToOrder,
} from '../services/amplifyDataService';

export interface ScheduledRide {
  orderId: string;
  status: 'upcoming' | 'ready' | 'accepted' | 'dismissed';
  scheduledFor: string;
  label: string;
  originAddress: string;
  destAddress: string;
  originLatitude: number;
  originLongitude: number;
  destLatitude: number;
  destLongitude: number;
  type: string;
  fareTotal: number;
  carId?: string | null;
}

export interface UseScheduledRidesResult {
  upcomingRides: ScheduledRide[];
  readyRides: ScheduledRide[];
  acceptedRides: ScheduledRide[];
  isLoading: boolean;
  dismissRide: (orderId: string) => void;
  refresh: () => void;
}

const PAST_TOLERANCE_MS = 5 * 60 * 1000;
const FUTURE_LIMIT_MS = 24 * 60 * 60 * 1000;

const formatScheduleLabel = (isoDate: string): string => {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return 'Fecha no disponible';
  return d.toLocaleString('es-MX', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
};

const isEligibleScheduledOrder = (o: { status: string; scheduledFor?: string | null }, now: number): boolean => {
  if (!o.scheduledFor) return false;
  const scheduledMs = Date.parse(o.scheduledFor);
  if (!Number.isFinite(scheduledMs)) return false;
  const diff = scheduledMs - now;
  if (diff > FUTURE_LIMIT_MS) return false;
  if (diff < -PAST_TOLERANCE_MS && o.status === 'SCHEDULED') return false;
  if (o.status === 'SCHEDULED' || o.status === 'PENDING' || o.status === 'ACCEPTED') return true;
  return false;
};

export const useScheduledRides = (): UseScheduledRidesResult => {
  const [isLoading, setIsLoading] = useState(true);
  const [rides, setRides] = useState<ScheduledRide[]>([]);
  const subsRef = useRef<ReturnType<typeof subscribeToOrder>[]>([]);
  const mountedRef = useRef(true);

  const cleanupSubs = useCallback(() => {
    subsRef.current.forEach((sub) => sub.unsubscribe());
    subsRef.current = [];
  }, []);

  const refresh = useCallback(async () => {
    cleanupSubs();
    setIsLoading(true);

    try {
      const orders = await listAllUserOrders();
      const now = Date.now();
      const eligible = orders.filter((o) => isEligibleScheduledOrder(o, now));

      const mapped: ScheduledRide[] = eligible.map((o) => {
        const scheduledMs = Date.parse(o.scheduledFor!);
        const pastDue = (scheduledMs - now) < PAST_TOLERANCE_MS;
        const isReady = pastDue || o.status === 'PENDING';
        const isAccepted = o.status === 'ACCEPTED';

        return {
          orderId: o.id,
          status: isAccepted ? 'accepted' : isReady ? 'ready' : 'upcoming',
          scheduledFor: o.scheduledFor!,
          label: formatScheduleLabel(o.scheduledFor!),
          originAddress: o.originAddress ?? '',
          destAddress: o.destAddress ?? '',
          originLatitude: o.originLatitude,
          originLongitude: o.originLongitude,
          destLatitude: o.destLatitude,
          destLongitude: o.destLongitude,
          type: o.type,
          fareTotal: o.fareTotal,
          carId: o.carId ?? null,
        };
      });

      if (mountedRef.current) {
        setRides(mapped);
        setIsLoading(false);
      }

      for (const o of eligible) {
        const sub = subscribeToOrder(o.id, (updated) => {
          if (!updated || !mountedRef.current) return;
          setRides((prev) => {
            if (updated.status === 'CANCELLED' || updated.status === 'COMPLETED') {
              return prev.filter((r) => r.orderId !== o.id);
            }
            const isAccepted = updated.status === 'ACCEPTED';
            const isReady = updated.status === 'PENDING' || (updated.status === 'SCHEDULED' && o.scheduledFor && Date.parse(o.scheduledFor) - Date.now() < PAST_TOLERANCE_MS);
            return prev.map((r) =>
              r.orderId === o.id
                ? {
                    ...r,
                    status: (isAccepted ? 'accepted' : isReady ? 'ready' : r.status) as ScheduledRide['status'],
                  }
                : r,
            );
          });
        });
        subsRef.current.push(sub);
      }
    } catch {
      if (mountedRef.current) setIsLoading(false);
    }
  }, [cleanupSubs]);

  useEffect(() => {
    mountedRef.current = true;
    refresh().catch(() => {});
    return () => {
      mountedRef.current = false;
      cleanupSubs();
    };
  }, [refresh, cleanupSubs]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refresh().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [refresh]);

  const dismissRide = useCallback((orderId: string) => {
    setRides((prev) =>
      prev.map((r) => (r.orderId === orderId ? { ...r, status: 'dismissed' as const } : r)),
    );
  }, []);

  const upcomingRides = rides.filter((r) => r.status === 'upcoming');
  const readyRides = rides.filter((r) => r.status === 'ready');
  const acceptedRides = rides.filter((r) => r.status === 'accepted');

  return { upcomingRides, readyRides, acceptedRides, isLoading, dismissRide, refresh };
};
