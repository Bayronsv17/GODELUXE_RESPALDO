import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { persistCapturedTrip } from '../dist/settlement/index.mjs';

const cutover = '2026-09-05T20:00:00.000Z';
const base = { id: 'trip-new', status: 'COMPLETED', createdAt: '2026-09-05T20:01:00.000Z',
  updatedAt: '2026-09-05T20:03:00.000Z', paymentIntentId: 'pi_test', paymentProvider: 'STRIPE',
  paymentStatus: 'CAPTURED', currency: 'MXN' };
const receipt = { id: 'pi_test', status: 'succeeded', currency: 'mxn', amount_received: 4600, metadata: { orderId: base.id } };
const fixture = (initial = base) => {
  let order = { ...initial };
  const writes = [];
  const graphql = async (query, variables) => {
    if (query.includes('GetTripSettlement')) return { getOrder: { ...order } };
    assert.match(query, /SettleCapturedTrip/);
    writes.push(variables);
    order = { ...order, ...variables.input };
    return { updateOrder: { id: order.id } };
  };
  return { graphql, writes, settle: (intent = receipt) => persistCapturedTrip({ orderId: base.id, intent, graphql }) };
};
beforeEach(() => { process.env.TRIP_SETTLEMENT_CUTOVER_AT = cutover; });

test('one conditional write records all captured amounts and retries do not write again', async () => {
  const f = fixture();
  assert.equal((await f.settle()).settled, true);
  assert.equal((await f.settle()).replayed, true);
  assert.equal(f.writes.length, 1);
  assert.deepEqual(f.writes[0].input, { id: base.id, paymentStatus: 'CAPTURED', amountCapturedCents: 4600,
    platformFeeAmountCents: 552, providerEarningsAmountCents: 4048, paymentCapturedAt: f.writes[0].input.paymentCapturedAt });
  assert.equal(f.writes[0].condition.updatedAt.eq, base.updatedAt);
});
test('leaves historical trips untouched', async () => {
  const f = fixture({ ...base, createdAt: '2026-09-05T18:53:35.556Z' });
  assert.equal((await f.settle()).managed, false);
  assert.equal(f.writes.length, 0);
});
test('requires a deployment cutover', async () => {
  delete process.env.TRIP_SETTLEMENT_CUTOVER_AT;
  await assert.rejects(fixture().settle(), /CUTOVER_REQUIRED/);
});
test('fills missing fee/net after a webhook wrote only the captured total', async () => {
  const f = fixture({ ...base, amountCapturedCents: 4600 });
  await f.settle();
  assert.equal(f.writes[0].input.providerEarningsAmountCents, 4048);
});
test('preserves a coherent previously recorded fee policy', async () => {
  const f = fixture({ ...base, amountCapturedCents: 4600, platformFeeAmountCents: 920, providerEarningsAmountCents: 3680 });
  assert.equal((await f.settle()).replayed, true);
  assert.equal(f.writes.length, 0);
});
test('refuses mismatched receipts, currencies, invalid amounts and uncaptured authorizations', async () => {
  for (const change of [
    { id: 'pi_other' }, { metadata: { orderId: 'other' } }, { status: 'requires_capture' },
    { currency: 'usd' }, { amount_received: 0 }, { amount_received: 1.5 }, { amount_received: undefined },
  ]) {
    const f = fixture();
    await assert.rejects(f.settle({ ...receipt, ...change }), /TRIP_SETTLEMENT_/);
    assert.equal(f.writes.length, 0);
  }
});
test('never replaces conflicting recorded amounts', async () => {
  const f = fixture({ ...base, platformFeeAmountCents: 100 });
  await assert.rejects(f.settle(), /AMOUNTS_CONFLICT/);
  assert.equal(f.writes.length, 0);
});
test('late capture events preserve refunds, disputes and cancellations', async () => {
  for (const change of [{ status: 'CANCELLED' }, { paymentStatus: 'REFUNDED' }, { paymentStatus: 'DISPUTE_LOST' }]) {
    const f = fixture({ ...base, ...change });
    assert.equal((await f.settle()).settled, false);
    assert.equal(f.writes.length, 0);
  }
});
test('failed storage is not reported as a successful settlement', async () => {
  await assert.rejects(persistCapturedTrip({ orderId: base.id, intent: receipt, graphql: async query => {
    if (query.includes('GetTripSettlement')) return { getOrder: base };
    throw new Error('storage unavailable');
  } }), /storage unavailable/);
});
test('rechecks state after a conditional conflict and never overwrites a concurrent refund', async () => {
  let reads = 0, writes = 0;
  const result = await persistCapturedTrip({ orderId: base.id, intent: receipt, graphql: async query => {
    if (query.includes('GetTripSettlement')) return { getOrder: { ...base, paymentStatus: ++reads === 1 ? 'CAPTURED' : 'REFUNDED' } };
    writes++;
    throw new Error('ConditionalCheckFailedException');
  } });
  assert.equal(writes, 1);
  assert.equal(result.settled, false);
});
