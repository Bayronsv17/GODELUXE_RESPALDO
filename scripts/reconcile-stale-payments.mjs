#!/usr/bin/env node

/**
 * reconcile-stale-payments
 *
 * One-time script: finds PaymentIntents in Stripe with status=requires_capture,
 * matches them to Orders via metadata.orderId, captures them, and updates
 * the Order with paymentIntentId + paymentStatus: 'CAPTURED'.
 *
 * Requires env vars:
 *   STRIPE_SECRET_KEY  — Stripe secret key (sk_test_ or sk_live_)
 *   GRAPHQL_ENDPOINT   — AppSync GraphQL URL
 *   GRAPHQL_API_KEY     — AppSync API key
 */

import { createHash } from 'crypto';

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
const GRAPHQL_ENDPOINT = process.env.GRAPHQL_ENDPOINT;
const GRAPHQL_API_KEY = process.env.GRAPHQL_API_KEY;

const fetchGraphQL = async (query, variables = {}) => {
  const res = await fetch(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': GRAPHQL_API_KEY },
    body: JSON.stringify({ query, variables }),
  });

  const payload = await res.json();
  if (!res.ok || payload.errors?.length) {
    const msg = payload.errors?.map(e => e.message).filter(Boolean).join(' | ');
    throw new Error(msg || `GraphQL HTTP ${res.status}`);
  }
  if (!payload.data) throw new Error('GraphQL: no data');
  return payload.data;
};

const fetchStripeJson = async (url, options = {}) => {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}`, ...options.headers },
    ...options,
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`Stripe error ${res.status}: ${body.substring(0, 300)}`);
  return JSON.parse(body);
};

const listUncapturedPaymentIntents = async () => {
  const allPIs = [];
  let startingAfter = null;

  console.log('Listing PaymentIntents from Stripe and filtering requires_capture...');

  while (true) {
    let url = 'https://api.stripe.com/v1/payment_intents?limit=100';
    if (startingAfter) url += `&starting_after=${startingAfter}`;

    const data = await fetchStripeJson(url);
    for (const pi of data.data || []) {
      if (pi.status !== 'requires_capture') continue;

      allPIs.push({
        id: pi.id,
        amount: pi.amount,
        currency: pi.currency,
        created: new Date(pi.created * 1000).toISOString(),
        metadata: pi.metadata || {},
        status: pi.status,
      });
    }

    if (!data.has_more) break;
    startingAfter = data.data[data.data.length - 1].id;
  }

  console.log(`Found ${allPIs.length} uncaptured PaymentIntents`);
  return allPIs;
};

const reconcilePaymentIntent = async (pi) => {
  const orderId = pi.metadata?.orderId?.trim();
  if (!orderId) {
    console.log(`  SKIP ${pi.id}: no orderId in metadata`);
    return { action: 'skip', reason: 'no orderId in metadata' };
  }

  // Query order
  let order;
  try {
    const data = await fetchGraphQL(
      `query GetOrder($id: ID!) { getOrder(id: $id) { id status paymentStatus paymentIntentId } }`,
      { id: orderId },
    );
    order = data?.getOrder;
  } catch (err) {
    console.log(`  ERROR ${pi.id}: GraphQL error for order ${orderId}: ${err.message.substring(0, 200)}`);
    return { action: 'error', reason: err.message };
  }

  if (!order) {
    console.log(`  SKIP ${pi.id}: order ${orderId} not found`);
    return { action: 'skip', reason: 'order not found' };
  }

  if (order.status !== 'COMPLETED') {
    console.log(`  SKIP ${pi.id}: order ${orderId} status is ${order.status} (not COMPLETED)`);
    return { action: 'skip', reason: `order status ${order.status}` };
  }

  if (order.paymentStatus === 'CAPTURED') {
    console.log(`  SKIP ${pi.id}: order ${orderId} already captured`);
    return { action: 'skip', reason: 'already captured' };
  }

  // Step 1: Update Order with paymentIntentId
  console.log(`  UPDATE ${pi.id}: setting paymentIntentId on order ${orderId} (current: ${order.paymentIntentId || 'null'})`);
  try {
    await fetchGraphQL(
      `mutation UpdatePayment($input: UpdateOrderInput!) {
        updateOrder(input: $input) { id paymentIntentId paymentStatus }
      }`,
      { input: { id: orderId, paymentIntentId: pi.id, paymentStatus: 'AUTHORIZED' } },
    );
  } catch (err) {
    const msg = err.message || '';
    if (msg.includes('FieldUndefined') || msg.includes('is undefined')) {
      // Schema field missing — silently continue
      console.log(`  WARN ${pi.id}: schema missing fields, continuing`);
    } else {
      console.log(`  ERROR ${pi.id}: failed to update order: ${msg.substring(0, 200)}`);
      return { action: 'error', reason: msg };
    }
  }

  // Step 2: Capture the PaymentIntent via Stripe API
  console.log(`  CAPTURE ${pi.id}: capturing via Stripe API...`);

  const idempotencyKey = `reconcile:${pi.id}:${Math.floor(Date.now() / 60000)}`;

  const captureResponse = await fetch(
    `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(pi.id)}/capture`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': idempotencyKey,
      },
    },
  );

  const captureBody = await captureResponse.text();

  if (!captureResponse.ok) {
    if (captureResponse.status === 400) {
      try {
        const parsed = JSON.parse(captureBody);
        if (parsed?.error?.code === 'charge_expired_for_capture') {
          console.log(`  EXPIRED ${pi.id}: PI expired, marking as FAILED`);

          try {
            await fetchGraphQL(
              `mutation UpdatePayment($input: UpdateOrderInput!) {
                updateOrder(input: $input) { id paymentIntentId paymentStatus }
              }`,
              { input: { id: orderId, paymentIntentId: pi.id, paymentStatus: 'FAILED' } },
            );
          } catch { /* ignore */ }

          return { action: 'expired', reason: 'charge expired for capture' };
        }
      } catch { /* ignore */ }
    }

    console.log(`  ERROR ${pi.id}: Stripe capture failed: ${captureBody.substring(0, 300)}`);
    return { action: 'error', reason: captureBody.substring(0, 200) };
  }

  // Step 3: Update Order as CAPTURED
  console.log(`  SUCCESS ${pi.id}: captured! Updating order as CAPTURED`);

  try {
    await fetchGraphQL(
      `mutation UpdatePayment($input: UpdateOrderInput!) {
        updateOrder(input: $input) { id paymentIntentId paymentStatus }
      }`,
      { input: { id: orderId, paymentIntentId: pi.id, paymentStatus: 'CAPTURED' } },
    );
  } catch (err) {
    console.log(`  WARN ${pi.id}: captured but failed to update order status: ${err.message.substring(0, 200)}`);
  }

  return { action: 'captured', amount: pi.amount, currency: pi.currency };
};

const main = async () => {
  if (!STRIPE_SECRET_KEY) { console.error('STRIPE_SECRET_KEY required'); process.exit(1); }
  if (!GRAPHQL_ENDPOINT) { console.error('GRAPHQL_ENDPOINT required'); process.exit(1); }
  if (!GRAPHQL_API_KEY) { console.error('GRAPHQL_API_KEY required'); process.exit(1); }

  console.log('=== Reconcile Stale Payments ===\n');

  const allPIs = await listUncapturedPaymentIntents();

  if (allPIs.length === 0) {
    console.log('No stale PIs to reconcile. Exiting.');
    return;
  }

  let captured = 0;
  let skipped = 0;
  let expired = 0;
  let errors = 0;

  for (const pi of allPIs) {
    console.log(`\n--- ${pi.id} (created ${pi.created}) ---`);
    const result = await reconcilePaymentIntent(pi);

    switch (result.action) {
      case 'captured':
        captured++;
        break;
      case 'expired':
        expired++;
        break;
      case 'error':
        errors++;
        break;
      case 'skip':
        skipped++;
        break;
    }
  }

  console.log(`\n=== Summary ===`);
  console.log(`Total PIs: ${allPIs.length}`);
  console.log(`Captured:  ${captured}`);
  console.log(`Expired:   ${expired}`);
  console.log(`Skipped:   ${skipped}`);
  console.log(`Errors:    ${errors}`);
};

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
