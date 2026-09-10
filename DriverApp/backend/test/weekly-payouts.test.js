import assert from 'node:assert/strict';
import test from 'node:test';
import { WeeklyPayoutProcessor, cashOffsetId, payoutDateKey, weeklyPayoutId } from '../src/projectors/weekly-payouts.js';

const activeAccount = accountId => ({
  accountId, status: 'ACTIVE', chargesEnabled: true, payoutsEnabled: true,
  detailsSubmitted: true, requirements: [], bankLast4: '6789', bankName: 'Banco Sandbox',
});

test('weekly payout identifiers are stable for the scheduled UTC date', () => {
  const date = new Date('2026-09-07T15:00:00.000Z');
  assert.equal(payoutDateKey(date), '2026-09-07');
  assert.equal(weeklyPayoutId('driver-1', date), 'WEEKLY#2026-09-07#driver-1');
  assert.equal(cashOffsetId('driver-1', '2026-09-07T14:00:00.000Z'), 'CASH_OFFSET#driver-1#2026-09-07T14:00:00.000Z');
});

test('reserves the canonical balance before creating one idempotent Stripe transfer', async () => {
  const calls = [];
  const repository = {
    async listPendingPayoutTransfers() { return { items: [], nextToken: null }; },
    async listPayoutCandidates() {
      return { items: [{ providerUserId: 'driver-1', availableCents: 8800, cashCommissionDueCents: 0, currency: 'MXN' }], nextToken: null };
    },
    async getProvider() {
      return { id: 'provider-1', userId: 'driver-1', stripeAccountId: 'acct_driver' };
    },
    async syncStripeAccount(_id, _sub, account) {
      calls.push({ operation: 'sync', account });
      return { id: 'provider-1', userId: 'driver-1', stripeAccountId: 'acct_driver' };
    },
    async reserveWeeklyPayout(input) {
      calls.push({ operation: 'reserve', input });
      return {
        id: input.payoutId, providerUserId: input.provider.userId,
        destinationAccountId: input.provider.stripeAccountId, amountCents: input.amountCents,
        currency: input.currency, status: 'PENDING', scheduledAt: input.scheduledAt,
      };
    },
    async markPayoutTransferred(id, transferId) { calls.push({ operation: 'mark', id, transferId }); },
  };
  const stripeConnect = {
    async getAccount(accountId) { calls.push({ operation: 'account', accountId }); return activeAccount(accountId); },
    async findTransfer(input) { calls.push({ operation: 'find', input }); return null; },
    async createTransfer(input) { calls.push({ operation: 'transfer', input }); return { transferId: 'tr_1', reconciled: false }; },
  };
  const clock = () => new Date('2026-09-07T15:00:00.000Z');
  const result = await new WeeklyPayoutProcessor({ repository, stripeConnect, clock }).run(clock());

  assert.deepEqual(result, { transferred: 1, reconciled: 0, replayed: 0, not_ready: 0, ignored: 0, offset: 0, deferred: 0, failed: 0 });
  assert.deepEqual(calls.map(call => call.operation), ['account', 'sync', 'reserve', 'account', 'sync', 'find', 'transfer', 'mark']);
  const transfer = calls.find(call => call.operation === 'transfer').input;
  assert.equal(transfer.amountCents, 8800);
  assert.equal(transfer.idempotencyKey, 'weekly-transfer:WEEKLY#2026-09-07#driver-1');
  assert.equal(transfer.transferGroup, 'WEEKLY#2026-09-07#driver-1');
});

test('does not reserve or transfer money until Stripe confirms payouts are active', async () => {
  let reserveCalls = 0;
  const repository = {
    async listPendingPayoutTransfers() { return { items: [], nextToken: null }; },
    async listPayoutCandidates() { return { items: [{ providerUserId: 'driver-1', availableCents: 8800, cashCommissionDueCents: 0 }], nextToken: null }; },
    async getProvider() { return { id: 'provider-1', userId: 'driver-1', stripeAccountId: 'acct_driver' }; },
    async syncStripeAccount() { return { id: 'provider-1' }; },
    async reserveWeeklyPayout() { reserveCalls += 1; },
  };
  const stripeConnect = {
    async getAccount(accountId) { return { ...activeAccount(accountId), status: 'RESTRICTED', payoutsEnabled: false }; },
    async findTransfer() { throw new Error('must not reconcile'); },
    async createTransfer() { throw new Error('must not transfer'); },
  };
  const result = await new WeeklyPayoutProcessor({ repository, stripeConnect }).run(new Date('2026-09-07T15:00:00.000Z'));
  assert.equal(result.not_ready, 1);
  assert.equal(reserveCalls, 0);
});

test('never pays a canonical row that still contains legacy balance fields', async () => {
  let stripeCalls = 0;
  const processor = new WeeklyPayoutProcessor({
    repository: {},
    stripeConnect: { async getAccount() { stripeCalls += 1; } },
  });
  const result = await processor.reserveAndTransfer({
    providerUserId: 'driver-1', availableCents: 18_800,
    cashCommissionDueCents: 0, comisionEfectivoPendienteCents: 40_000,
    currency: 'MXN',
  }, new Date('2026-09-07T15:00:00.000Z'));
  assert.deepEqual(result, { state: 'reconciliation_required' });
  assert.equal(stripeCalls, 0);
});

test('retries a previously reserved payout with the same Stripe idempotency key', async () => {
  const transferInputs = [];
  const payout = {
    id: 'WEEKLY#2026-09-07#driver-1', providerUserId: 'driver-1', destinationAccountId: 'acct_driver',
    amountCents: 8800, currency: 'MXN', status: 'PENDING', scheduledAt: '2026-09-07T15:00:00.000Z',
  };
  const repository = {
    async listPendingPayoutTransfers() { return { items: [payout], nextToken: null }; },
    async listPayoutCandidates() { return { items: [], nextToken: null }; },
    async getProvider() { return { id: 'provider-1', userId: 'driver-1', stripeAccountId: 'acct_driver' }; },
    async syncStripeAccount() { return { id: 'provider-1' }; },
    async markPayoutTransferred() {},
  };
  const stripeConnect = {
    async getAccount(accountId) { return activeAccount(accountId); },
    async findTransfer() { return null; },
    async createTransfer(input) { transferInputs.push(input); return { transferId: 'tr_same', reconciled: false }; },
  };
  const result = await new WeeklyPayoutProcessor({ repository, stripeConnect }).run(new Date('2026-09-14T15:00:00.000Z'));
  assert.equal(result.transferred, 1);
  assert.equal(transferInputs[0].idempotencyKey, 'weekly-transfer:WEEKLY#2026-09-07#driver-1');
});

test('signals batch failure so Lambda async retry can retry an ambiguous Stripe request safely', async () => {
  const repository = {
    async listPendingPayoutTransfers() {
      return { items: [{ id: 'p-1', providerUserId: 'driver-1', destinationAccountId: 'acct_driver', amountCents: 8800, currency: 'MXN', status: 'PENDING' }], nextToken: null };
    },
    async listPayoutCandidates() { return { items: [], nextToken: null }; },
    async getProvider() { return { id: 'provider-1', userId: 'driver-1', stripeAccountId: 'acct_driver' }; },
    async syncStripeAccount() { return { id: 'provider-1' }; },
  };
  const stripeConnect = {
    async getAccount(accountId) { return activeAccount(accountId); },
    async findTransfer() { return null; },
    async createTransfer() { throw new Error('network result unknown'); },
  };
  await assert.rejects(
    new WeeklyPayoutProcessor({ repository, stripeConnect }).run(new Date('2026-09-07T15:00:00.000Z')),
    error => error.code === 'PAYOUT_BATCH_INCOMPLETE' && error.summary.failed === 1,
  );
});

test('offsets cash commissions before reserving the amount visible to the driver', async () => {
  const calls = [];
  const repository = {
    async listPendingPayoutTransfers() { return { items: [], nextToken: null }; },
    async listPayoutCandidates() { return { items: [{
      providerUserId: 'driver-1', availableCents: 10_000, cashCommissionDueCents: 2_000,
      currency: 'MXN', updatedAt: '2026-09-07T14:00:00.000Z',
    }], nextToken: null }; },
    async settleCashCommission(input) { calls.push({ operation: 'offset', input }); },
    async getProvider() { return { id: 'provider-1', userId: 'driver-1', stripeAccountId: 'acct_driver' }; },
    async syncStripeAccount() { return { id: 'provider-1' }; },
    async reserveWeeklyPayout(input) {
      calls.push({ operation: 'reserve', input });
      return { id: input.payoutId, providerUserId: 'driver-1', destinationAccountId: 'acct_driver', amountCents: input.amountCents, currency: 'MXN', status: 'PENDING' };
    },
    async markPayoutTransferred() {},
  };
  const stripeConnect = {
    async getAccount(accountId) { return activeAccount(accountId); },
    async findTransfer() { return null; },
    async createTransfer(input) { calls.push({ operation: 'transfer', input }); return { transferId: 'tr_net', reconciled: false }; },
  };
  const clock = () => new Date('2026-09-07T15:00:00.000Z');
  const result = await new WeeklyPayoutProcessor({ repository, stripeConnect, clock }).run(clock());
  assert.equal(result.transferred, 1);
  assert.equal(calls.find(call => call.operation === 'offset').input.amountCents, 2_000);
  assert.equal(calls.find(call => call.operation === 'reserve').input.amountCents, 8_000);
  assert.equal(calls.find(call => call.operation === 'reserve').input.expectedCashCommissionDueCents, 0);
  assert.equal(calls.find(call => call.operation === 'transfer').input.amountCents, 8_000);
});

test('uses all card earnings to settle larger cash debt without creating a Stripe transfer', async () => {
  let transferCalls = 0;
  const repository = {
    async listPendingPayoutTransfers() { return { items: [], nextToken: null }; },
    async listPayoutCandidates() { return { items: [{
      providerUserId: 'driver-1', availableCents: 1_000, cashCommissionDueCents: 2_000,
      currency: 'MXN', updatedAt: '2026-09-07T14:00:00.000Z',
    }], nextToken: null }; },
    async settleCashCommission() {},
  };
  const stripeConnect = { async createTransfer() { transferCalls += 1; } };
  const result = await new WeeklyPayoutProcessor({ repository, stripeConnect }).run(new Date('2026-09-07T15:00:00.000Z'));
  assert.equal(result.offset, 1);
  assert.equal(transferCalls, 0);
});

test('marks an old ambiguous transfer from Stripe reconciliation without posting again', async () => {
  let createCalls = 0;
  const payout = {
    id: 'WEEKLY#2026-08-03#driver-1', providerUserId: 'driver-1', destinationAccountId: 'acct_driver',
    amountCents: 8800, currency: 'MXN', status: 'PENDING', scheduledAt: '2026-08-03T15:00:00.000Z',
  };
  const repository = {
    async listPendingPayoutTransfers() { return { items: [payout], nextToken: null }; },
    async listPayoutCandidates() { return { items: [], nextToken: null }; },
    async getProvider() { return { id: 'provider-1', userId: 'driver-1', stripeAccountId: 'acct_driver' }; },
    async syncStripeAccount() { return { id: 'provider-1' }; },
    async markPayoutTransferred() {},
  };
  const stripeConnect = {
    async getAccount(accountId) { return activeAccount(accountId); },
    async findTransfer() { return { transferId: 'tr_recovered', reconciled: true }; },
    async createTransfer() { createCalls += 1; },
  };
  const result = await new WeeklyPayoutProcessor({ repository, stripeConnect }).run(new Date('2026-09-07T15:00:00.000Z'));
  assert.equal(result.reconciled, 1);
  assert.equal(createCalls, 0);
});
