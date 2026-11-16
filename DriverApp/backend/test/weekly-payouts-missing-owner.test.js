import assert from 'node:assert/strict';
import test from 'node:test';
import { WeeklyPayoutProcessor } from '../src/projectors/weekly-payouts.js';

const monday = new Date('2026-11-09T09:00:00.000Z');
const receipt = (driver = 'removed-driver') => ({
  id: `WEEKLY#2026-09-21#${driver}`, providerUserId: driver,
  destinationAccountId: 'acct_original', amountCents: 25940, currency: 'MXN',
  status: 'IN_TRANSIT', transferId: `tr_${driver}`, stripePayoutId: `po_${driver}`,
});

test('six missing owners need review without errors, writes or Stripe calls; the active driver still runs', async t => {
  const errors = [];
  t.mock.method(console, 'error', message => errors.push(message));
  const receipts = Array.from({ length: 6 }, (_, index) => receipt(`removed-${index}`));
  const original = structuredClone(receipts);
  const provider = { id: 'active', userId: 'active', stripeAccountId: 'acct_active' };
  const stripeReads = [];
  const forbidden = () => assert.fail('must not change financial records or move money');
  const repository = {
    async listPendingPayoutInitiations() { return { items: receipts, nextToken: null }; },
    async listPendingPayoutTransfers() { return { items: [], nextToken: null }; },
    async listPayoutCandidates() {
      return { items: [{ providerUserId: 'active', availableCents: 6232, currency: 'MXN' }], nextToken: null };
    },
    async getProvider(driver) { return driver === 'active' ? provider : null; },
    async syncStripeAccount() { return provider; },
    reserveWeeklyPayout: forbidden, observeBankPayout: forbidden,
    markPayoutTransferred: forbidden, markPayoutInitiated: forbidden,
  };
  const stripeConnect = {
    async getAccount(accountId) {
      stripeReads.push(accountId);
      return { accountId, status: 'ACTIVE', payoutsEnabled: true };
    },
    async getPlatformBalance() { stripeReads.push('platform'); return { availableCents: 0 }; },
    getPayout: forbidden, createTransfer: forbidden, createPayout: forbidden,
  };
  const processor = new WeeklyPayoutProcessor({ repository, stripeConnect });
  for (const date of [monday, new Date('2026-11-16T09:00:00Z')]) {
    const summary = await processor.run(date);
    assert.equal(summary.manual_review, 6);
    assert.equal(summary.liquidity_pending, 1);
    assert.equal(summary.failed, 0);
    assert.equal(summary.transferred, 0);
  }
  assert.deepEqual(stripeReads, ['acct_active', 'platform', 'acct_active', 'platform']);
  assert.deepEqual(receipts, original);
  assert.deepEqual(errors, []);
});

test('a restored owner resumes observation of the same bank deposit without paying twice', async () => {
  const payout = receipt();
  let owner = null;
  const observed = [];
  const processor = new WeeklyPayoutProcessor({
    repository: {
      async getProvider() { return owner; },
      async observeBankPayout(previous, bank) { observed.push({ previous, bank }); },
    },
    stripeConnect: {
      async getPayout(input) {
        assert.equal(input.payoutId, payout.stripePayoutId);
        assert.equal(input.transferId, payout.transferId);
        return { payoutId: input.payoutId, status: 'paid' };
      },
      async createTransfer() { assert.fail('must not transfer again'); },
      async createPayout() { assert.fail('must not deposit again'); },
    },
  });
  assert.deepEqual(await processor.transferReservedPayout(payout, monday), {
    state: 'manual_review', reason: 'PROVIDER_NOT_FOUND',
  });
  owner = { userId: payout.providerUserId, stripeAccountId: payout.destinationAccountId };
  assert.deepEqual(await processor.transferReservedPayout(payout, monday), { state: 'replayed' });
  assert.equal(observed.length, 1);
});

test('existing profiles with a different owner or connected account still fail safely', async () => {
  const payout = receipt();
  for (const owner of [
    { userId: 'another-driver', stripeAccountId: payout.destinationAccountId },
    { userId: payout.providerUserId, stripeAccountId: 'acct_replaced' },
    { userId: payout.providerUserId },
  ]) {
    const processor = new WeeklyPayoutProcessor({
      repository: { async getProvider() { return owner; } },
      stripeConnect: { async getPayout() { assert.fail('must not read a different account'); } },
    });
    await assert.rejects(processor.transferReservedPayout(payout, monday), { code: 'PAYOUT_ACCOUNT_CONFLICT' });
  }
});

test('an unavailable provider lookup remains a retryable failure, not a missing owner', async t => {
  const errors = [];
  t.mock.method(console, 'error', message => errors.push(JSON.parse(message)));
  const payout = receipt();
  const processor = new WeeklyPayoutProcessor({
    repository: {
      async listPendingPayoutInitiations() { return { items: [payout], nextToken: null }; },
      async listPendingPayoutTransfers() { return { items: [], nextToken: null }; },
      async listPayoutCandidates() { return { items: [], nextToken: null }; },
      async getProvider() { throw Object.assign(new Error('lookup unavailable'), { code: 'READ_UNAVAILABLE' }); },
    },
    stripeConnect: {},
  });
  await assert.rejects(processor.run(monday), error => {
    assert.equal(error.code, 'PAYOUT_BATCH_INCOMPLETE');
    assert.equal(error.summary.failed, 1);
    assert.equal(error.summary.manual_review, 0);
    return true;
  });
  assert.deepEqual(errors, [{
    operation: 'WEEKLY_PAYOUT_ITEM_FAILED', scope: 'PENDING_BANK_PAYOUTS',
    payoutId: payout.id, code: 'READ_UNAVAILABLE',
  }]);
});
