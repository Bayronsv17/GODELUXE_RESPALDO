import { persistCapturedTrip, settlementCutover, type CapturedIntent } from '../_shared/capturedTripSettlement';
/**
 * captureStalePayments — Scheduled Lambda
 *
 * Lists uncaptured PaymentIntents from Stripe, finds their Orders via metadata,
 * and captures them if the Order status is COMPLETED.
 *
 * Runs every 5 minutes via EventBridge.
 */

import type { ScheduledHandler } from 'aws-lambda';

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
const GRAPHQL_ENDPOINT = process.env.GRAPHQL_ENDPOINT;
const GRAPHQL_API_KEY = process.env.GRAPHQL_API_KEY;

const MAX_PIS_PER_RUN = 1000;
const MAX_PAGES_PER_RUN = 10;

type GraphQLPayload<TData> = {
  data?: TData;
  errors?: Array<{ message?: string }>;
};

type Order = {
  id: string;
  status: string;
  createdAt: string;
  paymentProvider: string | null;
  paymentStatus: string | null;
  paymentIntentId: string | null;
};

const gqlRequest = async <TData>(query: string, variables?: Record<string, unknown>): Promise<TData> => {
  if (!GRAPHQL_ENDPOINT || !GRAPHQL_API_KEY) {
    throw new Error('Missing GRAPHQL_ENDPOINT or GRAPHQL_API_KEY env vars');
  }

  const response = await fetch(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': GRAPHQL_API_KEY,
    },
    body: JSON.stringify({ query, variables }),
  });

  const payload = (await response.json()) as GraphQLPayload<TData>;
  if (!response.ok || payload.errors?.length) {
    const details = payload.errors?.map((item) => item.message).filter(Boolean).join(' | ');
    throw new Error(details || `GraphQL HTTP ${response.status}`);
  }

  if (!payload.data) {
    throw new Error('GraphQL response without data');
  }

  return payload.data;
};

/**
 * List PaymentIntents from Stripe with `requires_capture` status.
 * Uses the Stripe API directly — no AppSync involved.
 */
type Candidate = CapturedIntent & { id: string; amount: number; created: number; metadata: Record<string, string> };
const listUncapturedPaymentIntents = async (): Promise<Candidate[]> => {
  if (!STRIPE_SECRET_KEY) throw new Error('Missing STRIPE_SECRET_KEY');
  const cutover = Math.floor(settlementCutover() / 1000);
  const results: Candidate[] = [];
  let startingAfter: string | null = null;
  const seenCursors = new Set<string>();
  for (let page = 0; page < MAX_PAGES_PER_RUN; page += 1) {
    const url = new URL('https://api.stripe.com/v1/payment_intents');
    url.searchParams.set('limit', '100');
    // Future trips only: do not backfill or capture historical orders.
    url.searchParams.set('created[gte]', String(cutover));
    if (startingAfter) url.searchParams.set('starting_after', startingAfter);
    const response = await fetch(url, { method: 'GET', headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}` } });
    if (!response.ok) throw new Error(`Stripe list HTTP ${response.status}`);
    const data = await response.json() as { data: Candidate[]; has_more: boolean };
    for (const pi of data.data) {
      if (['requires_capture', 'succeeded'].includes(pi.status ?? '')) results.push(pi);
    }
    if (data.has_more && (page === MAX_PAGES_PER_RUN - 1 || results.length >= MAX_PIS_PER_RUN)) {
      console.error(JSON.stringify({ code: 'TRIP_SETTLEMENT_SCAN_LIMIT', inspectedPages: page + 1 }));
    }
    if (!data.has_more || !data.data.length || results.length >= MAX_PIS_PER_RUN) break;
    startingAfter = data.data[data.data.length - 1].id;
    if (seenCursors.has(startingAfter)) throw new Error('STRIPE_RECONCILIATION_CURSOR_REPEATED');
    seenCursors.add(startingAfter);
  }
  return results.slice(0, MAX_PIS_PER_RUN);
};

const capturePaymentIntentViaStripe = async (
  paymentIntentId: string,
): Promise<{ status: string; amountReceived: number | null; intent?: CapturedIntent }> => {
  if (!STRIPE_SECRET_KEY) throw new Error('Missing STRIPE_SECRET_KEY');

  const idempotencyKey = `cron-capture:${paymentIntentId}`;

  const captureResponse = await fetch(
    `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}/capture`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': idempotencyKey,
      },
    },
  );

  const body = await captureResponse.text();

  if (!captureResponse.ok && captureResponse.status === 400) {
    try {
      const parsed = JSON.parse(body) as { error?: { code?: string } };
      if (parsed?.error?.code === 'charge_expired_for_capture') {
        console.log(`[captureStale] PI ${paymentIntentId} expired`);
        return { status: 'expired', amountReceived: null };
      }
    } catch { /* ignore */ }
  }

  if (!captureResponse.ok) {
    // PI might be already captured or canceled
    try {
      const parsed = JSON.parse(body) as { error?: { message?: string } };
      throw new Error(`Stripe capture failed: ${parsed?.error?.message ?? body.substring(0, 300)}`);
    } catch (e) {
      throw e instanceof Error ? e : new Error(`Stripe capture failed: ${body.substring(0, 300)}`);
    }
  }

  const parsed = JSON.parse(body) as CapturedIntent;
  if (parsed.status !== 'succeeded') {
    throw new Error(`Capture status is ${parsed.status ?? 'unknown'}`);
  }

  return {
    status: parsed.status ?? 'succeeded',
    intent: parsed,
    amountReceived: typeof parsed.amount_received === 'number' ? parsed.amount_received : null,
  };
};

const updateOrderPaymentStatus = async (orderId: string, paymentIntentId: string, paymentStatus: string): Promise<void> => {
  await gqlRequest(
    `mutation UpdatePayment($input: UpdateOrderInput!) {
      updateOrder(input: $input) { id paymentIntentId paymentStatus }
    }`,
    { input: { id: orderId, paymentIntentId, paymentStatus } },
  );
};

export const handler: ScheduledHandler = async () => {
  const startTime = Date.now();
  console.log('[captureStale] Starting Stripe-first reconciliation run');

  if (!STRIPE_SECRET_KEY) {
    console.error('[captureStale] STRIPE_SECRET_KEY not configured');
    return;
  }

  try {
    // Step 1: List uncaptured PIs directly from Stripe
    const uncapturedPIs = await listUncapturedPaymentIntents();
    console.log(`[captureStale] Found ${uncapturedPIs.length} payment candidates in Stripe`);

    let captured = 0;
    let expired = 0;
    let skipped = 0;
    let failed = 0;

    for (const pi of uncapturedPIs) {
      const orderId = pi.metadata?.orderId?.trim();

      if (!orderId) {
        console.log(`[captureStale] SKIP ${pi.id}: no orderId in metadata`);
        skipped++;
        continue;
      }

      // Step 2: Get the Order from AppSync
      let order: Order | null = null;
      try {
        const data = await gqlRequest<{ getOrder: Order | null }>(
          `query GetOrder($id: ID!) { getOrder(id: $id) { id status createdAt paymentProvider paymentStatus paymentIntentId } }`,
          { id: orderId },
        );
        order = data?.getOrder;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        console.warn(`[captureStale] SKIP ${pi.id}: GraphQL error for order ${orderId}: ${msg.substring(0, 200)}`);
        skipped++;
        continue;
      }

      if (!order) {
        console.log(`[captureStale] SKIP ${pi.id}: order ${orderId} not found`);
        skipped++;
        continue;
      }

      if (!Number.isFinite(Date.parse(order.createdAt)) || Date.parse(order.createdAt) < settlementCutover()) {
        skipped++;
        continue;
      }

      if (order.status !== 'COMPLETED') {
        console.log(`[captureStale] SKIP ${pi.id}: order status is ${order.status} (not COMPLETED)`);
        skipped++;
        continue;
      }

      // A Stripe receipt with stale metadata must never turn a cash trip into a card charge.
      if (!['STRIPE', 'CARD'].includes(order.paymentProvider ?? '') || order.paymentIntentId !== pi.id) {
        skipped++;
        continue;
      }

      if (pi.status === 'succeeded') {
        try {
          await persistCapturedTrip({ orderId, intent: pi, graphql: gqlRequest });
        } catch (error) {
          failed++;
          console.error('[captureStale] Settlement retry failed', error instanceof Error ? error.message : 'unknown');
        }
        continue;
      }

      if (order.paymentIntentId && order.paymentIntentId !== pi.id) {
        skipped++;
        continue;
      }

      if (order.paymentStatus === 'CAPTURED') {
        console.log(`[captureStale] SKIP ${pi.id}: already captured`);
        skipped++;
        continue;
      }

      // Step 4: Capture the PI via Stripe
      try {
        const result = await capturePaymentIntentViaStripe(pi.id);

        if (result.status === 'expired') {
          try {
            await updateOrderPaymentStatus(orderId, pi.id, 'FAILED');
          } catch { /* ignore */ }
          expired++;
          continue;
        }

        if (!result.intent) throw new Error('TRIP_SETTLEMENT_RECEIPT_MISSING');
        await persistCapturedTrip({ orderId, intent: result.intent, graphql: gqlRequest });

        captured++;
        console.log(`[captureStale] CAPTURED ${pi.id}: order=${orderId} amount=${result.amountReceived ?? 'unknown'}`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        console.error(`[captureStale] FAILED ${pi.id}: ${msg.substring(0, 300)}`);
        failed++;
      }
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`[captureStale] Done in ${elapsed}s: captured=${captured} expired=${expired} skipped=${skipped} failed=${failed}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    console.error(`[captureStale] Fatal: ${msg.substring(0, 500)}`);
  }
};
