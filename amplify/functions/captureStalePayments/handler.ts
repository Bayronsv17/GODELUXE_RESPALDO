/**
 * captureStalePayments — Scheduled Lambda
 *
 * Lists uncaptured PaymentIntents from Stripe, finds their Orders via metadata,
 * and captures them if the Order status is COMPLETED.
 *
 * Runs every 5 minutes via EventBridge.
 */

import type { ScheduledHandler } from 'aws-lambda';
import { sweepSearchExpiries } from '../searchExpiry/sweep';

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
const GRAPHQL_ENDPOINT = process.env.GRAPHQL_ENDPOINT;
const GRAPHQL_API_KEY = process.env.GRAPHQL_API_KEY;

const MAX_PIS_PER_RUN = 100;

type GraphQLPayload<TData> = {
  data?: TData;
  errors?: Array<{ message?: string }>;
};

type Order = {
  id: string;
  status: string;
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
const listUncapturedPaymentIntents = async (): Promise<Array<{
  id: string;
  amount: number;
  metadata: Record<string, string>;
}>> => {
  if (!STRIPE_SECRET_KEY) throw new Error('Missing STRIPE_SECRET_KEY');

  const results: Array<{ id: string; amount: number; metadata: Record<string, string> }> = [];
  let startingAfter: string | null = null;

  while (true) {
    let url = 'https://api.stripe.com/v1/payment_intents?limit=100';
    if (startingAfter) url += `&starting_after=${startingAfter}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}` },
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Stripe list failed: ${body.substring(0, 300)}`);
    }

    const data = (await response.json()) as {
      data: Array<{
        id: string;
        status: string;
        amount: number;
        metadata: Record<string, string>;
      }>;
      has_more: boolean;
    };

    for (const pi of data.data) {
      if (pi.status === 'requires_capture') {
        results.push({ id: pi.id, amount: pi.amount, metadata: pi.metadata || {} });
      }
    }

    if (!data.has_more) break;
    startingAfter = data.data[data.data.length - 1].id;

    if (results.length >= MAX_PIS_PER_RUN) break;
  }

  return results;
};

const capturePaymentIntentViaStripe = async (
  paymentIntentId: string,
): Promise<{ status: string; amountReceived: number | null }> => {
  if (!STRIPE_SECRET_KEY) throw new Error('Missing STRIPE_SECRET_KEY');

  const idempotencyKey = `cron-capture:${paymentIntentId}:${Math.floor(Date.now() / 60000)}`;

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

  const parsed = JSON.parse(body) as { status?: string; amount_received?: number };
  if (parsed.status !== 'succeeded') {
    throw new Error(`Capture status is ${parsed.status ?? 'unknown'}`);
  }

  return {
    status: parsed.status ?? 'succeeded',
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

export const handler: ScheduledHandler = async event => {
  try { await sweepSearchExpiries(); }
  catch { console.error(JSON.stringify({ code: 'SEARCH_EXPIRY_SWEEP_FAILED' })); }
  if (event.source === 'godeluxe.search-expiry') return;
  const startTime = Date.now();
  console.log('[captureStale] Starting Stripe-first reconciliation run');

  if (!STRIPE_SECRET_KEY) {
    console.error('[captureStale] STRIPE_SECRET_KEY not configured');
    return;
  }

  try {
    // Step 1: List uncaptured PIs directly from Stripe
    const uncapturedPIs = await listUncapturedPaymentIntents();
    console.log(`[captureStale] Found ${uncapturedPIs.length} uncaptured PIs in Stripe`);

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
          `query GetOrder($id: ID!) { getOrder(id: $id) { id status paymentStatus paymentIntentId } }`,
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

      if (order.status !== 'COMPLETED') {
        console.log(`[captureStale] SKIP ${pi.id}: order status is ${order.status} (not COMPLETED)`);
        skipped++;
        continue;
      }

      if (order.paymentStatus === 'CAPTURED') {
        console.log(`[captureStale] SKIP ${pi.id}: already captured`);
        skipped++;
        continue;
      }

      // Step 3: Update Order with paymentIntentId first
      if (!order.paymentIntentId) {
        try {
          await gqlRequest(
            `mutation UpdatePayment($input: UpdateOrderInput!) {
              updateOrder(input: $input) { id paymentIntentId paymentStatus }
            }`,
            { input: { id: orderId, paymentIntentId: pi.id, paymentStatus: 'AUTHORIZED' } },
          );
          console.log(`[captureStale] UPDATED ${pi.id}: set paymentIntentId on order ${orderId}`);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('FieldUndefined') || msg.includes('is undefined')) {
            console.warn(`[captureStale] WARN ${pi.id}: schema missing paymentIntentId field, continuing`);
          } else {
            console.warn(`[captureStale] WARN ${pi.id}: failed to update order: ${msg.substring(0, 200)}`);
          }
        }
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

        // Step 5: Update Order as CAPTURED
        try {
          await updateOrderPaymentStatus(orderId, pi.id, 'CAPTURED');
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('FieldUndefined')) {
            console.warn(`[captureStale] WARN ${pi.id}: captured but schema missing paymentStatus field`);
          } else {
            console.warn(`[captureStale] WARN ${pi.id}: captured but failed to update order: ${msg.substring(0, 200)}`);
          }
        }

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
