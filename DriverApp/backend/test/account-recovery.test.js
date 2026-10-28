import assert from 'node:assert/strict';
import test from 'node:test';
import { recoverDriverAccount } from '../src/stripe/account-recovery.js';

const owned = { id: 'acct_existing123', object: 'v2.core.account', metadata: { driver_sub: 'driver-1' }, livemode: false, dashboard: 'none', defaults: { responsibilities: { requirements_collector: 'application' } }, identity: { country: 'mx', entity_type: 'individual' }, applied_configurations: ['recipient'] };
function run(pages, account = owned) {
  const calls = [];
  const promise = recoverDriverAccount({ driverSub: 'driver-1', expectedLivemode: false, apiVersion: '2026-07-29.dahlia', stripeRequest: async (url, options) => {
    calls.push({ url, options });
    assert.equal(options.method, 'GET');
    assert.equal(new URL(url).origin, 'https://api.stripe.com');
    assert.equal(options.headers['stripe-version'], '2026-07-29.dahlia');
    return url.includes('/accounts/acct_') ? account : pages.shift();
  } });
  return { promise, calls };
}
const blocked = error => error.code === 'STRIPE_ACCOUNT_BINDING_FAILED' && error.statusCode === 409;

test('recovers only the exact driver metadata across every page, then verifies account ownership', async () => {
  const { promise, calls } = run([
    { data: [{ ...owned, metadata: { driver_sub: 'another-driver' } }], next_page_url: '/v2/core/accounts?page=page_2' },
    { data: [owned], next_page_url: null },
  ]);
  assert.equal((await promise).id, owned.id);
  assert.equal(calls.length, 3);
  assert.equal(new URL(calls[2].url).searchParams.get('include[1]'), 'identity');
});

test('does not rotate keys or create anything when no matching account exists', async () => {
  const { promise, calls } = run([{ data: [{ ...owned, metadata: { driver_sub: 'another-driver' } }], next_page_url: null }]);
  await assert.rejects(promise, blocked);
  assert.equal(calls.length, 1);
});

test('does not pick an arbitrary account when multiple accounts belong to the driver', async () => {
  const { promise, calls } = run([
    { data: [owned], next_page_url: '/v2/core/accounts?page=page_2' },
    { data: [{ ...owned, id: 'acct_duplicate123' }], next_page_url: null },
  ]);
  await assert.rejects(promise, blocked);
  assert.equal(calls.length, 2);
});

test('never mixes live and test accounts', async () => {
  await assert.rejects(run([{ data: [{ ...owned, livemode: true }], next_page_url: null }]).promise, blocked);
});

test('a complete empty list permits explicit controlled recreation only when requested', async () => {
  let called = false;
  const account = await recoverDriverAccount({ driverSub: 'driver-1', expectedLivemode: true, apiVersion: '2026-07-29.dahlia', allowMissing: true, stripeRequest: async (url, options) => {
    called = true;
    assert.equal(new URL(url).searchParams.get('limit'), '20');
    assert.equal(options.method, 'GET');
    return { data: [], next_page_url: null };
  } });
  assert.equal(called, true);
  assert.equal(account, null);
});

test('requires fresh matching ownership, Custom controls, Mexican individual identity and recipient configuration', async () => {
  for (const patch of [
    { id: 'acct_other123' }, { object: 'account' }, { metadata: { driver_sub: 'other-driver' } },
    { livemode: true }, { dashboard: 'express' }, { defaults: null },
    { identity: { country: 'us', entity_type: 'individual' } },
    { identity: { country: 'mx', entity_type: 'company' } }, { applied_configurations: ['customer'] },
  ]) {
    await assert.rejects(run([{ data: [owned], next_page_url: null }], { ...owned, ...patch }).promise, blocked);
  }
});

test('does not follow untrusted pagination links or incomplete lists', async () => {
  for (const page of [
    { data: [owned] }, { data: null, next_page_url: null },
    { data: [owned], next_page_url: 'https://external.example/accounts' },
    { data: [owned], next_page_url: '/v2/core/accounts?limit=20' },
    { data: [owned], next_page_url: '' },
  ]) {
    await assert.rejects(run([page]).promise, blocked);
  }
});

test('propagates read failures without attempting another creation', async () => {
  const unavailable = new Error('read unavailable');
  await assert.rejects(recoverDriverAccount({ driverSub: 'driver-1', expectedLivemode: false, apiVersion: 'test', stripeRequest: async () => { throw unavailable; } }), error => error === unavailable);
});
