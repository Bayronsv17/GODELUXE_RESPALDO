import { expire } from './runtime';
import { stripeJson } from './runtime';

export async function sweepSearchExpiries() {
  const cutover = Date.parse(process.env.SEARCH_EXPIRY_CUTOVER_AT ?? '');
  if (!Number.isFinite(cutover)) return { enabled: false, released: 0, failed: 0 };
  let cursor: string | undefined;
  const counts = { enabled: true, released: 0, failed: 0 };
  const seen = new Set<string>();
  const inspect = async (intent: { id: string; status: string; metadata?: { orderId?: string } }) => {
    if (seen.has(intent.id) || !['requires_capture', 'canceled'].includes(intent.status) || !intent.metadata?.orderId) return;
    seen.add(intent.id);
    try {
      const result = await expire({ orderId: intent.metadata.orderId, paymentIntentId: intent.id });
      if (result.outcome === 'released') counts.released++;
    } catch { counts.failed++; console.error(JSON.stringify({ code: 'SEARCH_RELEASE_RETRY_PENDING' })); }
  };
  // Search outstanding holds directly so completed payments cannot push an
  // older retained amount outside the recent-receipt scan. Every candidate is
  // re-read through Stripe and the canonical Order before any cancellation.
  let searchPage: string | undefined;
  const visitedPages = new Set<string>();
  try {
    for (let page = 0; page < 10; page++) {
      const query = new URLSearchParams({ limit: '100', query: `status:'requires_capture' AND created>=${Math.floor(cutover / 1000)}` });
      if (searchPage) query.set('page', searchPage);
      const results = await stripeJson(`/v1/payment_intents/search?${query}`) as {
        data: Array<{ id: string; status: string; metadata?: { orderId?: string } }>; has_more: boolean; next_page?: string;
      };
      for (const intent of results.data) await inspect(intent);
      if (!results.has_more) break;
      if (!results.next_page || visitedPages.has(results.next_page)) throw Error('SEARCH_EXPIRY_CURSOR_INVALID');
      visitedPages.add(results.next_page); searchPage = results.next_page;
      if (page === 9) throw Error('SEARCH_EXPIRY_SCAN_LIMIT');
    }
  } catch { console.error(JSON.stringify({ code: 'SEARCH_EXPIRY_INDEX_RETRY_PENDING' })); }
  // Also reconcile recently canceled receipts whose database confirmation was
  // lost. The normal list provides a fallback while the search index catches up.
  for (let page = 0; page < 10; page++) {
    const query = new URLSearchParams({ limit: '100', 'created[gte]': String(Math.floor(cutover / 1000)) });
    if (cursor) query.set('starting_after', cursor);
    const list = await stripeJson(`/v1/payment_intents?${query}`) as {
      data: Array<{ id: string; status: string; metadata?: { orderId?: string } }>; has_more: boolean;
    };
    for (const intent of list.data) await inspect(intent);
    if (!list.has_more) return counts;
    const next = list.data.at(-1)?.id;
    if (!next || next === cursor) throw Error('SEARCH_EXPIRY_CURSOR_INVALID');
    cursor = next;
    if (page === 9) throw Error('SEARCH_EXPIRY_SCAN_LIMIT');
  }
  return counts;
}

export function createSweepHandler(sweep: typeof sweepSearchExpiries, delegate: (...args: unknown[]) => Promise<unknown>) {
  return async (...args: unknown[]) => {
    try { console.log(JSON.stringify({ code: 'SEARCH_EXPIRY_SWEEP', ...await sweep() })); }
    catch { console.error(JSON.stringify({ code: 'SEARCH_EXPIRY_SWEEP_FAILED' })); }
    const event = args[0] as { source?: string } | undefined;
    // The additional minute rule only releases expired searches. It must not
    // shorten the existing five-minute grace for completed-trip captures.
    if (event?.source === 'godeluxe.search-expiry') return { checked: true };
    return delegate(...args);
  };
}
