import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { parseFinancialOrderRecord } from '../../src/financial/order-financial.js';

process.env.STRIPE_SECRET_KEY = 'sk_test_fixture_only';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_fixture_only';
process.env.GRAPHQL_ENDPOINT = 'https://graphql.example.test';
process.env.GRAPHQL_API_KEY = 'fixture-only';
process.env.TRIP_SETTLEMENT_CUTOVER_AT = '2026-09-05T20:00:00.000Z';
const { handler: webhook } = await import('../dist/webhook/index.mjs');
const { handler: cron } = await import('../dist/stale/index.mjs');
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });
const base = { id: 'trip-new', carId: 'car-test', status: 'COMPLETED', refundStatus: 'NONE', createdAt: '2026-09-05T20:01:00.000Z',
  updatedAt: '2026-09-05T20:03:00.000Z', paymentIntentId: 'pi_test', paymentProvider: 'STRIPE',
  paymentStatus: 'AUTHORIZED', currency: 'MXN' };
const receipt = { id: 'pi_test', status: 'succeeded', currency: 'mxn', amount_received: 4600,
  amount: 4600, created: Date.parse(base.createdAt) / 1000, metadata: { orderId: base.id } };
const json = value => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
const signedEvent = () => {
  const body = JSON.stringify({ id: 'evt_new', type: 'payment_intent.succeeded', data: { object: receipt } });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${body}`).digest('hex');
  return { body, headers: { 'stripe-signature': `t=${timestamp},v1=${signature}` } };
};
const fixture = ({ failWrite = false, captured = true, paymentProvider = 'STRIPE', createdAt = base.createdAt } = {}) => {
  let order = { ...base, createdAt, paymentProvider, paymentStatus: captured ? 'CAPTURED' : 'AUTHORIZED' };
  const writes = [], calls = [], statuses = [];
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), method: options?.method ?? 'GET' });
    if (String(url).startsWith('https://api.stripe.com/v1/payment_intents?')) {
      assert.equal(new URL(url).searchParams.get('created[gte]'), String(Date.parse(process.env.TRIP_SETTLEMENT_CUTOVER_AT) / 1000));
      return json({ data: [{ ...receipt, status: captured ? 'succeeded' : 'requires_capture' }], has_more: false });
    }
    if (String(url).endsWith('/capture')) return json(receipt);
    assert.equal(String(url), process.env.GRAPHQL_ENDPOINT);
    const { query, variables } = JSON.parse(options.body);
    if (query.includes('query GetOrder') || query.includes('GetTripSettlement')) return json({ data: { getOrder: order } });
    if (query.includes('SettleCapturedTrip')) {
      if (failWrite) return json({ errors: [{ message: 'storage unavailable' }] });
      writes.push(variables.input);
      order = { ...order, ...variables.input };
      return json({ data: { updateOrder: { id: order.id } } });
    }
    if (query.includes('query FindWebhook')) return json({ data: { listWebhookEvents: { items: [] } } });
    if (query.includes('mutation CreateWebhookEvent')) return json({ data: { createWebhookEvent: { id: 'webhook-new' } } });
    if (query.includes('UpdateWebhookProcessing')) statuses.push(variables.input.processingStatus);
    if (query.includes('query FindPaymentTransaction')) return json({ data: { listPaymentTransactions: { items: [] } } });
    if (query.includes('query FindAuditTrail')) return json({ data: { listAuditTrails: { items: [] } } });
    assert.doesNotMatch(query, /UpdateOrderFinancial|UpdateProviderPending/);
    return json({ data: {} });
  };
  return { writes, calls, statuses, getOrder: () => order };
};

test('signed capture webhook settles all amounts without any Stripe charge request', async () => {
  const f = fixture();
  assert.equal((await webhook(signedEvent())).statusCode, 200);
  assert.equal(f.writes.length, 1);
  assert.equal(f.getOrder().providerEarningsAmountCents, 4048);
  const projection = parseFinancialOrderRecord({ eventName: 'MODIFY', dynamodb: { NewImage: f.getOrder() } });
  assert.equal(projection.kind, 'CARD_EARNINGS');
  assert.equal(projection.targetProviderEarningsCents, 4048);
  assert.equal(f.calls.some(call => call.url.includes('api.stripe.com')), false);
});
test('webhook storage failure returns an error so delivery can retry', async () => {
  const f = fixture({ failWrite: true });
  assert.equal((await webhook(signedEvent())).statusCode, 500);
  assert.equal(f.writes.length, 0);
});
test('a bad webhook signature cannot write settlement', async () => {
  const f = fixture();
  assert.equal((await webhook({ ...signedEvent(), headers: { 'stripe-signature': 't=1,v1=bad' } })).statusCode, 400);
  assert.equal(f.calls.length, 0);
});
test('scheduled retry fills a captured trip even if Order already says CAPTURED', async () => {
  const f = fixture();
  await cron();
  await cron();
  assert.equal(f.writes.length, 1);
  assert.equal(f.calls.some(call => call.url.endsWith('/capture')), false);
});
test('scheduled capture writes amounts instead of only the CAPTURED flag', async () => {
  const f = fixture({ captured: false });
  await cron();
  assert.equal(f.calls.filter(call => call.url.endsWith('/capture')).length, 1);
  assert.equal(f.writes.length, 1);
  assert.equal(f.getOrder().amountCapturedCents, 4600);
  assert.equal(f.getOrder().platformFeeAmountCents, 552);
  assert.equal(f.getOrder().providerEarningsAmountCents, 4048);
});
test('scheduled processing never charges cash trips or rewrites their cash amounts', async () => {
  for (const captured of [true, false]) {
    const f = fixture({ captured, paymentProvider: 'CASH' });
    await cron();
    assert.equal(f.writes.length, 0);
    assert.equal(f.calls.some(call => call.url.endsWith('/capture')), false);
  }
});
test('an older Order with a newer PaymentIntent remains excluded', async () => {
  const f = fixture({ captured: false, createdAt: '2026-09-05T18:53:35.556Z' });
  await cron();
  assert.equal(f.writes.length, 0);
  assert.equal(f.calls.some(call => call.url.endsWith('/capture')), false);
});
