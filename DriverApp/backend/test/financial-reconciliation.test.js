import assert from 'node:assert/strict';
import test from 'node:test';
import { FinancialReconciliationProcessor } from '../src/projectors/financial-reconciliation.js';

const order = overrides => ({
  id: 'order-1', carId: 'car-1', status: 'COMPLETED', paymentProvider: 'STRIPE',
  paymentStatus: 'CAPTURED', paymentIntentId: 'pi_1', currency: 'MXN',
  amountCapturedCents: 10_000, platformFeeAmountCents: 1_200, providerEarningsAmountCents: 8_800,
  createdAt: '2026-09-01T12:00:00.000Z', updatedAt: '2026-09-01T13:00:00.000Z',
  paymentCapturedAt: '2026-09-01T13:00:00.000Z',
  ...overrides,
});

test('backfills captured trips page by page and commits the cursor after projection', async () => {
  const calls = [];
  const repository = {
    async getFinancialReconciliationCursor() { return 'cursor-before'; },
    async listFinancialProjectionCandidates(input) {
      calls.push({ operation: 'list', input });
      return { items: [order()], nextToken: null };
    },
    async saveFinancialReconciliationCursor(nextToken) { calls.push({ operation: 'cursor', nextToken }); },
  };
  const projector = {
    async project(projection) {
      calls.push({ operation: 'project', projection });
      return { replayed: false };
    },
  };
  const cutoverAt = '2026-09-01T00:00:00.000Z';
  const result = await new FinancialReconciliationProcessor({ repository, projector, cutoverAt }).run();
  assert.deepEqual(result, { projected: 1, replayed: 0, stale: 0, ignored: 0, pages: 1, deferred: false });
  assert.deepEqual(calls.map(call => call.operation), ['list', 'project', 'cursor']);
  assert.equal(calls[0].input.nextToken, 'cursor-before');
  assert.equal(calls[0].input.cutoverAt, cutoverAt);
  assert.equal(calls[1].projection.projectionId, 'CARD#pi_1');
  assert.equal(calls[2].nextToken, null);
});

test('does not advance the reconciliation cursor when financial projection fails', async () => {
  let cursorWrites = 0;
  const repository = {
    async getFinancialReconciliationCursor() { return null; },
    async listFinancialProjectionCandidates() { return { items: [order()], nextToken: 'cursor-after' }; },
    async saveFinancialReconciliationCursor() { cursorWrites += 1; },
  };
  const projector = { async project() { throw new Error('conditional projection failed'); } };
  await assert.rejects(new FinancialReconciliationProcessor({ repository, projector }).run());
  assert.equal(cursorWrites, 0);
});

test('replays existing movements without crediting the balance twice', async () => {
  const repository = {
    async getFinancialReconciliationCursor() { return null; },
    async listFinancialProjectionCandidates() { return { items: [order()], nextToken: null }; },
    async saveFinancialReconciliationCursor() {},
  };
  const projector = { async project() { return { replayed: true }; } };
  const result = await new FinancialReconciliationProcessor({ repository, projector }).run();
  assert.equal(result.projected, 0);
  assert.equal(result.replayed, 1);
});

test('parser defense ignores a legacy order returned by a stale reconciliation page', async () => {
  let projections = 0;
  const repository = {
    async getFinancialReconciliationCursor() { return null; },
    async listFinancialProjectionCandidates() {
      return { items: [order({ createdAt: '2026-08-31T23:59:59.999Z', updatedAt: '2027-01-01T00:00:00.000Z' })], nextToken: null };
    },
    async saveFinancialReconciliationCursor() {},
  };
  const projector = { async project() { projections += 1; return { replayed: false }; } };
  const result = await new FinancialReconciliationProcessor({
    repository, projector, cutoverAt: '2026-09-01T00:00:00.000Z',
  }).run();
  assert.equal(result.ignored, 1);
  assert.equal(projections, 0);
});
