import assert from 'node:assert/strict';
import test from 'node:test';
import { WeeklyPayoutProcessor } from '../src/projectors/weekly-payouts.js';
import { DriverService } from '../src/service.js';

// Stateful, in-memory audit of the processor across weekly runs. These doubles
// model the repository's reservation contract and Stripe's persistent records;
// they do not execute DynamoDB transactions or contact AWS/Stripe.
const monday2 = '2026-11-02T09:00:00.000Z';
const monday9 = '2026-11-09T09:00:00.000Z';

function fixture({ cardCents = 3344, cashDueCents = 456, platformCents = 0 } = {}) {
  let now = monday2;
  const balance = {
    providerUserId: 'audit-driver', availableCents: cardCents,
    cashCommissionDueCents: cashDueCents, reservedPayoutCents: 0,
    currency: 'MXN', updatedAt: '2026-10-28T20:10:10.717Z',
  };
  const provider = { id: 'audit-provider', userId: balance.providerUserId, stripeAccountId: 'acct_audit' };
  const payouts = new Map();
  const transfers = new Map();
  const bankPayouts = new Map();
  const offsets = new Set();
  const state = { platformCents, connectedCents: 0, transferPosts: 0, payoutPosts: 0, transferLookups: 0, bankAccountId: 'ba_current', loseTransferResponse: false, losePayoutResponse: false };
  const copy = value => structuredClone(value);
  const net = () => balance.availableCents + balance.reservedPayoutCents - balance.cashCommissionDueCents;
  const repository = {
    async listPendingPayoutTransfers() {
      return { items: [...payouts.values()].filter(p => p.status === 'PENDING' && !p.transferId).map(copy), nextToken: null };
    },
    async listPendingPayoutInitiations() {
      return { items: [...payouts.values()].filter(p => ['IN_TRANSIT', 'FAILED', 'CANCELED', 'PAID'].includes(p.status) && p.transferId).map(copy), nextToken: null };
    },
    async listPayoutCandidates() { return { items: balance.availableCents > 0 ? [copy(balance)] : [], nextToken: null }; },
    async getProvider() { return copy(provider); },
    async syncStripeAccount() { return copy(provider); },
    async getDriverBalance() { return copy(balance); },
    async listUnrecordedPayoutTransfers() {
      return [...payouts.values()].filter(p => p.status === 'PENDING' && !p.transferId).map(copy);
    },
    async getWallet() {
      return {
        availableCents: balance.availableCents, pendingCents: balance.reservedPayoutCents,
        cashCommissionDueCents: balance.cashCommissionDueCents, currency: 'MXN',
      };
    },
    async settleCashCommission(input) {
      if (offsets.has(input.settlementId)) return { replayed: true };
      assert.equal(input.balanceUpdatedAt, balance.updatedAt);
      assert.ok(balance.availableCents >= input.amountCents);
      assert.ok(balance.cashCommissionDueCents >= input.amountCents);
      offsets.add(input.settlementId);
      balance.availableCents -= input.amountCents;
      balance.cashCommissionDueCents -= input.amountCents;
      balance.updatedAt = input.occurredAt;
      return { replayed: false };
    },
    async reserveWeeklyPayout(input) {
      const existing = payouts.get(input.payoutId);
      if (existing) return { ...copy(existing), replayed: true };
      assert.ok(balance.availableCents >= input.amountCents);
      assert.equal(balance.cashCommissionDueCents, input.expectedCashCommissionDueCents);
      const payout = {
        id: input.payoutId, providerUserId: provider.userId,
        destinationAccountId: provider.stripeAccountId, amountCents: input.amountCents,
        currency: input.currency, status: 'PENDING', scheduledAt: input.scheduledAt,
      };
      balance.availableCents -= input.amountCents;
      balance.reservedPayoutCents += input.amountCents;
      balance.updatedAt = now;
      payouts.set(payout.id, payout);
      return copy(payout);
    },
    async markPayoutTransferred(id, transferId) {
      const p = payouts.get(id);
      if (p.transferId === transferId) return copy(p);
      assert.equal(p.status, 'PENDING');
      assert.ok(balance.reservedPayoutCents >= p.amountCents);
      balance.reservedPayoutCents -= p.amountCents;
      Object.assign(p, { transferId, status: 'IN_TRANSIT' });
      return copy(p);
    },
    async markPayoutInitiated(id, transferId, stripePayoutId, _now, attempt = 0) {
      const p = payouts.get(id);
      assert.equal(p.transferId, transferId);
      assert.equal(p.payoutAttempt ?? 0, attempt);
      assert.ok(!p.stripePayoutId || p.stripePayoutId === stripePayoutId);
      p.stripePayoutId = stripePayoutId;
      return copy(p);
    },
    async observeBankPayout(payout, bank) {
      const p = payouts.get(payout.id);
      assert.equal(p.stripePayoutId, bank.payoutId);
      p.status = { paid: 'PAID', failed: 'FAILED', canceled: 'CANCELED', pending: 'IN_TRANSIT', in_transit: 'IN_TRANSIT' }[bank.status];
      return copy(p);
    },
    async prepareBankPayoutRetry(payout, bank, runDate) {
      const p = payouts.get(payout.id);
      if (p.previousStripePayoutId === bank.payoutId && p.payoutAttempt === (payout.payoutAttempt ?? 0) + 1) return copy(p);
      assert.equal(p.status, 'FAILED');
      assert.equal(p.stripePayoutId, bank.payoutId);
      assert.notEqual(p.retryRunDate, runDate);
      p.previousStripePayoutId = p.stripePayoutId;
      delete p.stripePayoutId;
      p.status = 'IN_TRANSIT';
      p.payoutAttempt = (p.payoutAttempt ?? 0) + 1;
      p.retryRunDate = runDate;
      return copy(p);
    },
  };
  const stripeConnect = {
    async getAccount(accountId) { return { accountId, status: 'ACTIVE', payoutsEnabled: true, bankAccountId: state.bankAccountId }; },
    async ensurePlatformManagedPayouts() {},
    async getPlatformBalance() { return { availableCents: state.platformCents, currency: 'MXN' }; },
    async getBalance() { return { availableCents: state.connectedCents, pendingCents: 0, currency: 'MXN' }; },
    async findTransfer(input) {
      state.transferLookups++;
      const existing = transfers.get(input.transferGroup);
      return existing ? { ...copy(existing), reconciled: true } : null;
    },
    async createTransfer(input) {
      const prior = transfers.get(input.transferGroup);
      if (prior) {
        assert.equal(prior.idempotencyKey, input.idempotencyKey);
        assert.equal(prior.amountCents, input.amountCents);
        return copy(prior);
      }
      assert.ok(state.platformCents >= input.amountCents);
      state.transferPosts++;
      state.platformCents -= input.amountCents;
      state.connectedCents += input.amountCents;
      const transfer = { transferId: `tr_audit_${state.transferPosts}`, amountCents: input.amountCents, idempotencyKey: input.idempotencyKey };
      transfers.set(input.transferGroup, transfer);
      if (state.loseTransferResponse) {
        state.loseTransferResponse = false;
        throw new Error('Stripe executed transfer; response lost');
      }
      return copy(transfer);
    },
    async findPayout(input) {
      const existing = bankPayouts.get(`${input.canonicalPayoutId}#${input.attempt ?? 0}`);
      return existing ? { ...copy(existing), reconciled: true } : null;
    },
    async getPayout(input) {
      const bank = [...bankPayouts.values()].find(p => p.payoutId === input.payoutId);
      assert.ok(bank);
      return { ...copy(bank), currency: 'MXN', reconciled: true };
    },
    async confirmPayoutReturn(input) { return input.failureBalanceTransaction === 'txn_returned'; },
    async createPayout(input) {
      const key = `${input.canonicalPayoutId}#${input.attempt ?? 0}`;
      const prior = bankPayouts.get(key);
      if (prior) {
        assert.equal(prior.idempotencyKey, input.idempotencyKey);
        assert.equal(prior.amountCents, input.amountCents);
        return copy(prior);
      }
      state.payoutPosts++;
      assert.ok(state.connectedCents >= input.amountCents);
      state.connectedCents -= input.amountCents;
      const payout = { payoutId: `po_audit_${state.payoutPosts}`, amountCents: input.amountCents,
        status: 'pending', destinationId: state.bankAccountId, idempotencyKey: input.idempotencyKey };
      bankPayouts.set(key, payout);
      if (state.losePayoutResponse) {
        state.losePayoutResponse = false;
        throw new Error('Stripe executed bank payout; response lost');
      }
      return copy(payout);
    },
  };
  const processor = new WeeklyPayoutProcessor({ repository, stripeConnect, clock: () => new Date(now) });
  const service = new DriverService({ repository, stripeConnect });
  return {
    balance, payouts, transfers, bankPayouts, state, offsets, net, processor, repository, stripeConnect,
    async run(date) { now = date; return processor.run(new Date(date)); },
    async refreshedWallet() { return service.getWallet(provider.userId, { refreshStripe: true }); },
    credit(cents, date = '2026-11-05T12:00:00.000Z') { balance.availableCents += cents; balance.updatedAt = date; },
    cashCommission(cents, date = '2026-11-06T12:00:00.000Z') { balance.cashCommissionDueCents += cents; balance.updatedAt = date; },
  };
}

test('2888 cents survive an unfunded November 2 cut and are sent once on November 9 without new trips', async () => {
  const f = fixture();
  assert.equal(f.net(), 2888);
  const first = await f.run(monday2);
  assert.equal(first.liquidity_pending, 1);
  assert.equal(f.net(), 2888);
  assert.equal(f.balance.availableCents, 2888);
  assert.equal(f.balance.cashCommissionDueCents, 0);
  assert.equal(f.payouts.size, 0);
  f.state.platformCents = 3293;
  await f.run(monday9);
  await f.run(monday9);
  await f.run('2026-11-16T09:00:00.000Z');
  assert.equal(f.state.transferPosts, 1);
  assert.equal(f.state.payoutPosts, 1);
  assert.equal([...f.transfers.values()][0].amountCents, 2888);
  assert.equal(f.net(), 0);
  assert.equal(f.offsets.size, 1);
});

test('card credits and new cash commissions change the carryover once before the next cut', async () => {
  const f = fixture();
  await f.run(monday2);
  f.credit(5000);
  f.cashCommission(600);
  assert.equal(f.net(), 7288);
  f.state.platformCents = 20_000;
  await f.run(monday9);
  await f.run(monday9);
  assert.equal(f.state.transferPosts, 1);
  assert.equal([...f.transfers.values()][0].amountCents, 7288);
  assert.equal(f.net(), 0);
  assert.equal(f.offsets.size, 2);
});

test('an ambiguous old transfer and new earnings are reconciled as separate amounts without paying either twice', async () => {
  const f = fixture({ platformCents: 20_000 });
  f.state.loseTransferResponse = true;
  await assert.rejects(f.run(monday2), { code: 'PAYOUT_BATCH_INCOMPLETE' });
  assert.equal(f.balance.reservedPayoutCents, 2888);
  assert.equal(f.state.transferPosts, 1);
  f.credit(1000);
  await f.run(monday9);
  await f.run(monday9);
  assert.equal(f.state.transferPosts, 2);
  assert.equal(f.state.payoutPosts, 2);
  assert.deepEqual([...f.transfers.values()].map(x => x.amountCents), [2888, 1000]);
  assert.equal(f.net(), 0);
});

test('a lost bank payout response is recovered without another transfer or another bank payout', async () => {
  const f = fixture({ platformCents: 20_000 });
  f.state.losePayoutResponse = true;
  await assert.rejects(f.run(monday2), { code: 'PAYOUT_BATCH_INCOMPLETE' });
  assert.equal(f.state.transferPosts, 1);
  assert.equal(f.state.payoutPosts, 1);
  await f.run(monday9);
  await f.run(monday9);
  assert.equal(f.state.transferPosts, 1);
  assert.equal(f.state.payoutPosts, 1);
  assert.ok([...f.payouts.values()][0].stripePayoutId);
});

test('earnings credited after a reservation stay for the following weekly date', async () => {
  const f = fixture({ platformCents: 20_000 });
  await f.run(monday2);
  f.credit(1000, '2026-11-02T10:00:00.000Z');
  await f.run(monday2);
  assert.equal(f.state.transferPosts, 1);
  assert.equal(f.net(), 1000);
  await f.run(monday9);
  assert.equal(f.state.transferPosts, 2);
  assert.deepEqual([...f.transfers.values()].map(x => x.amountCents), [2888, 1000]);
  assert.equal(f.net(), 0);
});

test('recovers an already executed unrecorded transfer even with zero platform liquidity', async () => {
  const f = fixture({ platformCents: 2888 });
  f.state.loseTransferResponse = true;
  await assert.rejects(f.run(monday2), { code: 'PAYOUT_BATCH_INCOMPLETE' });
  assert.equal(f.state.platformCents, 0);
  const lookupsBefore = f.state.transferLookups;
  const retry = await f.run(monday9);
  assert.equal(retry.liquidity_pending, 0);
  assert.ok(f.state.transferLookups > lookupsBefore);
  assert.equal(f.state.transferPosts, 1);
  assert.equal(f.state.payoutPosts, 1);
  assert.equal(f.balance.reservedPayoutCents, 0);
});

test('records a failed deposit and preserves its returned funds without retrying an unconfirmed return', async () => {
  const f = fixture({ platformCents: 20_000 });
  await f.run(monday2);
  const bank = [...f.bankPayouts.values()][0];
  bank.status = 'failed';
  // Stripe returns the failed payout's money to the connected balance.
  f.state.connectedCents += bank.amountCents;
  await f.run(monday9);
  assert.equal([...f.payouts.values()][0].status, 'FAILED');
  assert.equal(f.net(), 0);
  assert.equal(f.state.payoutPosts, 1);
  assert.equal(bank.status, 'failed', 'bank failure requires a separate reconciliation path');
  const refreshed = await f.refreshedWallet();
  assert.equal(refreshed.availableCents + refreshed.pendingCents - refreshed.cashCommissionDueCents, 2888);
});

test('refresh reconciles an ambiguous transfer and counts the money once', async () => {
  const f = fixture({ platformCents: 2888 });
  f.state.loseTransferResponse = true;
  await assert.rejects(f.run(monday2), { code: 'PAYOUT_BATCH_INCOMPLETE' });
  const refreshed = await f.refreshedWallet();
  assert.equal(refreshed.availableCents + refreshed.pendingCents - refreshed.cashCommissionDueCents, 2888);
  assert.equal(f.balance.reservedPayoutCents, 0);
  assert.equal(f.state.connectedCents, 2888);
  assert.equal(f.state.transferPosts, 1);
});

test('replaces a failed deposit only after its return, with a new attempt and no second transfer', async () => {
  const f = fixture({ platformCents: 2888 });
  await f.run(monday2);
  const bank = [...f.bankPayouts.values()][0];
  Object.assign(bank, { status: 'failed', failureBalanceTransaction: 'txn_returned', failureCode: 'could_not_process' });
  f.state.connectedCents += bank.amountCents;
  await f.run(monday9);
  await f.run(monday9);
  assert.equal(f.state.transferPosts, 1);
  assert.equal(f.state.payoutPosts, 2);
  assert.equal(f.state.connectedCents, 0);
  assert.equal([...f.payouts.values()][0].payoutAttempt, 1);
});

test('a paid bank deposit is reconciled without another transfer or deposit', async () => {
  const f = fixture({ platformCents: 2888 });
  await f.run(monday2);
  [...f.bankPayouts.values()][0].status = 'paid';
  await f.run(monday9);
  await f.run(monday9);
  assert.equal([...f.payouts.values()][0].status, 'PAID');
  assert.equal(f.state.transferPosts, 1);
  assert.equal(f.state.payoutPosts, 1);
});

test('a canceled bank deposit stays canceled and is never automatically replaced', async () => {
  const f = fixture({ platformCents: 2888 });
  await f.run(monday2);
  Object.assign([...f.bankPayouts.values()][0], { status: 'canceled', failureBalanceTransaction: 'txn_returned' });
  f.state.connectedCents = 2888;
  await f.run(monday9);
  assert.equal([...f.payouts.values()][0].status, 'CANCELED');
  assert.equal(f.state.payoutPosts, 1);
});

test('a failed replacement with a lost response is recovered once and cannot be retried again in the same cut', async () => {
  const f = fixture({ platformCents: 2888 });
  await f.run(monday2);
  Object.assign([...f.bankPayouts.values()][0], { status: 'failed', failureBalanceTransaction: 'txn_returned', failureCode: 'could_not_process' });
  f.state.connectedCents = 2888;
  f.state.losePayoutResponse = true;
  await assert.rejects(f.run(monday9), { code: 'PAYOUT_BATCH_INCOMPLETE' });
  const replacement = [...f.bankPayouts.values()][1];
  Object.assign(replacement, { status: 'failed', failureBalanceTransaction: 'txn_returned', failureCode: 'could_not_process' });
  f.state.connectedCents = 2888;
  await f.run(monday9);
  await f.run(monday9);
  assert.equal(f.state.transferPosts, 1);
  assert.equal(f.state.payoutPosts, 2);
  assert.equal([...f.payouts.values()][0].status, 'FAILED');
  assert.equal([...f.payouts.values()][0].payoutAttempt, 1);
});

test('a permanent bank failure waits for an actual destination change before retrying', async () => {
  const f = fixture({ platformCents: 2888 });
  await f.run(monday2);
  Object.assign([...f.bankPayouts.values()][0], { status: 'failed', failureBalanceTransaction: 'txn_returned', failureCode: 'account_closed' });
  f.state.connectedCents = 2888;
  await f.run(monday9);
  assert.equal(f.state.payoutPosts, 1);
  f.state.bankAccountId = 'ba_corrected';
  await f.run(monday9);
  assert.equal(f.state.payoutPosts, 2);
  assert.equal(f.state.transferPosts, 1);
});

test('a confirmed return cannot start a new deposit if the connected funds are not available', async () => {
  const f = fixture({ platformCents: 2888 });
  await f.run(monday2);
  Object.assign([...f.bankPayouts.values()][0], { status: 'failed', failureBalanceTransaction: 'txn_returned', failureCode: 'could_not_process' });
  assert.equal((await f.run(monday9)).liquidity_pending, 1);
  assert.equal(f.state.payoutPosts, 1);
  assert.equal(f.state.transferPosts, 1);
});

test('concurrent weekly executions debit and transfer the carried balance only once', async () => {
  const f = fixture({ cashDueCents: 0, cardCents: 2888, platformCents: 10_000 });
  await Promise.allSettled([f.run(monday2), f.run(monday2)]);
  await f.run(monday2);
  assert.equal(f.state.transferPosts, 1);
  assert.equal(f.state.payoutPosts, 1);
  assert.equal(f.net(), 0);
});

test('wallet refresh restarts when a new trip changes the internal balance during its Stripe read', async () => {
  const f = fixture();
  const original = f.stripeConnect.getBalance;
  let first = true;
  f.stripeConnect.getBalance = async () => {
    const snapshot = await original();
    if (first) { first = false; f.credit(1000); }
    return snapshot;
  };
  const wallet = await f.refreshedWallet();
  assert.equal(wallet.availableCents + wallet.pendingCents - wallet.cashCommissionDueCents, 3888);
});

test('wallet refresh returns an actionable error instead of a mixed total under continuing balance changes', async () => {
  const f = fixture();
  f.stripeConnect.getBalance = async () => {
    f.credit(100);
    return { availableCents: 0, pendingCents: 0 };
  };
  await assert.rejects(f.refreshedWallet(), { code: 'WALLET_RECONCILIATION_PENDING' });
});

test('a late bank failure is detected even after an earlier paid observation', async () => {
  const f = fixture({ platformCents: 2888 });
  await f.run(monday2);
  const bank = [...f.bankPayouts.values()][0];
  bank.status = 'paid';
  await f.run(monday9);
  assert.equal([...f.payouts.values()][0].status, 'PAID');
  Object.assign(bank, { status: 'failed', failureCode: 'account_closed' });
  f.state.connectedCents = 2888;
  await f.run('2026-11-16T09:00:00.000Z');
  assert.equal([...f.payouts.values()][0].status, 'FAILED');
  assert.equal(f.state.payoutPosts, 1);
});
