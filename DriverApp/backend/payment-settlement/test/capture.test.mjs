import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
process.env.STRIPE_SECRET_KEY = 'sk_test_fixture_only';
process.env.GRAPHQL_ENDPOINT = 'https://graphql.example.test';
process.env.GRAPHQL_API_KEY = 'fixture-only';
process.env.COGNITO_USER_POOL_ID = 'us-east-1_fixture';
process.env.COGNITO_USER_POOL_CLIENT_ID = 'fixture';
process.env.TRIP_SETTLEMENT_CUTOVER_AT = '2026-09-05T20:00:00.000Z';
const { handler } = await import('../dist/test-only/capture.mjs');
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });
const base = { id: 'trip-new', status: 'COMPLETED', createdAt: '2026-09-05T20:01:00.000Z',
  updatedAt: '2026-09-05T20:03:00.000Z', paymentIntentId: 'pi_test', paymentProvider: 'STRIPE',
  paymentStatus: 'CAPTURED', currency: 'MXN' };
const receipt = { id: 'pi_test', status: 'succeeded', currency: 'mxn', amount_received: 4600,
  amount: 4600, metadata: { orderId: base.id } };
const event = { requestContext: { http: { method: 'POST' } }, headers: { authorization: 'Bearer test-only' },
  body: JSON.stringify({ action: 'capture', orderId: base.id, paymentIntentId: receipt.id }) };
const json = value => new Response(JSON.stringify(value), { status: 200 });
function fixture({ failWrite = false, status = 'succeeded', wrongOrder = false, paymentProvider = 'STRIPE' } = {}) {
  const writes = [], charges = [];
  global.fetch = async (url, options) => {
    if (String(url).endsWith('/capture')) { charges.push(url); return json(receipt); }
    if (String(url).includes('api.stripe.com')) return json({ ...receipt, status,
      metadata: { orderId: wrongOrder ? 'other' : base.id } });
    const { query, variables } = JSON.parse(options.body);
    if (query.includes('GetOrderForCapture') || query.includes('GetTripSettlement')) return json({ data: { getOrder: { ...base, paymentProvider } } });
    assert.match(query, /SettleCapturedTrip/);
    if (failWrite) return json({ errors: [{ message: 'storage unavailable' }] });
    writes.push(variables.input);
    return json({ data: { updateOrder: { id: base.id } } });
  };
  return { writes, charges };
}
test('already captured payment still persists missing settlement without charging again', async () => {
  const f = fixture();
  assert.equal((await handler(event)).statusCode, 200);
  assert.equal(f.writes[0].providerEarningsAmountCents, 4048);
  assert.equal(f.charges.length, 0);
});
test('a settlement failure after capture never falls through to another capture', async () => {
  const f = fixture({ failWrite: true });
  assert.equal((await handler(event)).statusCode, 503);
  assert.equal(f.charges.length, 0);
});
test('new capture records all amounts before responding successfully', async () => {
  const f = fixture({ status: 'requires_capture' });
  assert.equal((await handler(event)).statusCode, 200);
  assert.equal(f.charges.length, 1);
  assert.equal(f.writes[0].platformFeeAmountCents, 552);
});
test('refuses an unrelated trip before attempting capture', async () => {
  const f = fixture({ status: 'requires_capture', wrongOrder: true });
  assert.equal((await handler(event)).statusCode, 409);
  assert.equal(f.charges.length, 0);
  assert.equal(f.writes.length, 0);
});
test('cash trips never cause a Stripe capture even if a PaymentIntent was incorrectly attached', async () => {
  const f = fixture({ status: 'requires_capture', paymentProvider: 'CASH' });
  assert.equal((await handler(event)).statusCode, 409);
  assert.equal(f.charges.length, 0);
  assert.equal(f.writes.length, 0);
});
