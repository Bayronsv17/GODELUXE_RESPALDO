import assert from 'node:assert/strict';
import test from 'node:test';
import { createStripeConnectAdapter } from '../src/adapters/stripe-connect.js';

const config = { region: 'us-east-1', stripe: {
  secretArn: 'audit-secret', onboardingReturnOrigins: ['https://driver.example'], expectedLivemode: false,
} };
const input = { accountId: 'acct_driver', amountCents: 2888, currency: 'MXN', canonicalPayoutId: 'WEEKLY#2026-11-02#driver', transferId: 'tr_original' };
const bank = overrides => ({ id: 'po_original', amount: 2888, currency: 'mxn', status: 'pending',
  metadata: { canonical_payout_id: input.canonicalPayoutId, transfer_id: 'tr_original' }, ...overrides });
function adapter(handle) {
  return createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_audit' }; } },
    fetchImpl: async (url, options) => {
      assert.equal(options.headers.authorization, 'Bearer sk_test_audit');
      assert.equal(options.headers['stripe-account'], input.accountId);
      const payload = await handle(new URL(url), options);
      return { ok: true, async json() { return payload; } };
    },
  });
}

test('reconciles beyond the first 100 deposits and exhausts pages before returning a match', async () => {
  const urls = [];
  const a = adapter(url => {
    urls.push(url);
    return url.searchParams.has('starting_after')
      ? { data: [bank()], has_more: false }
      : { data: Array.from({ length: 100 }, (_, i) => bank({ id: `po_other_${i}`, metadata: {} })), has_more: true };
  });
  assert.equal((await a.findPayout(input)).payoutId, 'po_original');
  assert.equal(urls.length, 2);
  assert.equal(urls[1].searchParams.get('starting_after'), 'po_other_99');
});

test('a duplicate on a later page blocks creation instead of accepting the first match', async () => {
  const a = adapter(url => url.searchParams.has('starting_after')
    ? { data: [bank({ id: 'po_duplicate' })], has_more: false }
    : { data: [bank()], has_more: true });
  await assert.rejects(a.findPayout(input), { code: 'STRIPE_PAYOUT_DUPLICATE' });
});

test('repeated or empty pagination never implies no payout exists', async () => {
  for (const data of [[], [bank()]]) {
    const a = adapter(() => ({ data, has_more: true }));
    await assert.rejects(a.findPayout(input), { code: 'STRIPE_PAYOUT_RECONCILIATION_FAILED' });
  }
});

test('a replacement attempt is distinct from its failed predecessor and is reconciled by its own metadata', async () => {
  const a = adapter(() => ({ data: [bank({ status: 'failed' }), bank({ id: 'po_retry',
    metadata: { ...bank().metadata, payout_attempt: '1' } })], has_more: false }));
  assert.equal((await a.findPayout({ ...input, attempt: 1 })).payoutId, 'po_retry');
});

test('a known payout must match account scope, reservation, transfer, amount, currency and attempt', async () => {
  const a = adapter(url => {
    assert.equal(url.pathname, '/v1/payouts/po_original');
    return bank();
  });
  assert.equal((await a.getPayout({ ...input, payoutId: 'po_original' })).status, 'pending');
  for (const patch of [{ amountCents: 2889 }, { currency: 'USD' }, { transferId: 'tr_wrong' },
    { attempt: 1 }, { canonicalPayoutId: 'other-driver' }]) {
    await assert.rejects(a.getPayout({ ...input, payoutId: 'po_original', ...patch }), { code: 'STRIPE_PAYOUT_CONFLICT' });
  }
});

test('a failed payout exposes its return evidence without being treated as a missing payout', async () => {
  const a = adapter(() => ({ data: [bank({ status: 'failed', failure_balance_transaction: 'txn_returned',
    failure_code: 'could_not_process', destination: 'ba_original' })], has_more: false }));
  const result = await a.findPayout(input);
  assert.equal(result.status, 'failed');
  assert.equal(result.failureBalanceTransaction, 'txn_returned');
  assert.equal(result.destinationId, 'ba_original');
});

test('a bank retry requires the full available return from the exact failed payout', async () => {
  const transaction = { id: 'txn_returned', source: 'po_original', amount: 2888, net: 2888,
    currency: 'mxn', status: 'available', type: 'payout_failure' };
  const request = { ...input, payoutId: 'po_original', failureBalanceTransaction: 'txn_returned' };
  assert.equal(await adapter(() => transaction).confirmPayoutReturn(request), true);
  for (const patch of [{ source: 'po_other' }, { amount: 1000 }, { net: 1000 }, { status: 'pending' },
    { currency: 'usd' }, { type: 'transfer' }]) {
    assert.equal(await adapter(() => ({ ...transaction, ...patch })).confirmPayoutReturn(request), false);
  }
  assert.equal(await adapter(() => { throw new Error('must not fetch missing evidence'); })
    .confirmPayoutReturn({ ...request, failureBalanceTransaction: null }), false);
});

test('replacement bank payouts keep the original transfer and use their own attempt metadata and key', async () => {
  let form;
  const a = adapter((_url, options) => {
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['idempotency-key'], 'weekly-bank-payout:original:attempt:1');
    form = new URLSearchParams(options.body);
    return bank({ id: 'po_retry', metadata: { ...bank().metadata, payout_attempt: '1' } });
  });
  await a.createPayout({ ...input, attempt: 1, idempotencyKey: 'weekly-bank-payout:original:attempt:1' });
  assert.equal(form.get('metadata[payout_attempt]'), '1');
  assert.equal(form.get('metadata[transfer_id]'), 'tr_original');
  assert.equal(form.get('amount'), '2888');
});
