import { useEffect, useState } from 'react';
import { listDriverTripHistory } from '../services/driverApiService';
import type { Order } from '../types/order';
import { canonicalFinancial } from '../utils/tripFinancial';

/** Completion, payment settlement and passenger feedback arrive independently. */
export function useTripSummaryRefresh(order: Order): Order | null {
  const [snapshot, setSnapshot] = useState<Order | null>(null);
  useEffect(() => {
    if (order.status !== 'COMPLETED' || !order.createdAt) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const refresh = async () => {
      attempts += 1;
      let resolved = false;
      try {
        let nextToken: string | null = null;
        const seen = new Set<string>();
        // History is newest first. Bound pagination when opening an older trip.
        for (let pageNumber = 0; pageNumber < 10; pageNumber += 1) {
          const page = await listDriverTripHistory({
            fromDate: order.createdAt!, limit: 50, nextToken, signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          const updated = page.items.find(item => item.id === order.id && item.status === 'COMPLETED');
          if (updated) {
            setSnapshot(updated);
            resolved = canonicalFinancial(updated).status === 'SETTLED' && updated.providerRating != null;
            break;
          }
          if (!page.nextToken || seen.has(page.nextToken)) break;
          seen.add(page.nextToken);
          nextToken = page.nextToken;
        }
      } catch {
        // Keep the last authoritative snapshot during temporary network failures.
      }
      if (!controller.signal.aborted && !resolved && attempts < 24) {
        // The payment fallback runs every five minutes. Keep observing while
        // the summary is open, with less frequent reads after the first minute.
        timer = setTimeout(() => { refresh(); }, attempts < 12 ? 5000 : 30000);
      }
    };
    setSnapshot(null);
    refresh();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [order.id, order.createdAt, order.status]);
  return snapshot?.id === order.id ? snapshot : null;
}
