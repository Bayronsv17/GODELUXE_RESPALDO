import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createStripeWebhookSecretLoader } from '../src/adapters/stripe-webhook-secret.js';
import { createStripeConnectWebhookHandler } from '../src/projectors/stripe-connect-webhook.js';
import { STRIPE_WEBHOOK_TOLERANCE_SECONDS, verifyStripeWebhookSignature } from '../src/stripe/webhook-signature.js';

const secret = 'whsec_sandbox_fixture';
const now = new Date('2026-09-04T08:00:00.000Z');
const timestamp = Math.floor(now.getTime() / 1000);
const signature = (rawBody, value = secret, at = timestamp) => createHmac('sha256', value)
  .update(`${at}.${rawBody}`, 'utf8')
  .digest('hex');
const stripeEvent = overrides => ({
  id: 'evt_account_1',
  object: 'event',
  type: 'account.updated',
  livemode: false,
  account: 'acct_driver',
  created: timestamp,
  data: {
    object: {
      id: 'acct_driver',
      object: 'account',
      metadata: { driver_sub: 'driver-1' },
    },
  },
  ...overrides,
});
const apiEvent = (payload, signatureHeader) => {
  const body = JSON.stringify(payload);
  return {
    body,
    isBase64Encoded: false,
    headers: { 'Stripe-Signature': signatureHeader ?? `t=${timestamp},v1=${signature(body)}` },
  };
};
const activeAccount = {
  accountId: 'acct_driver', status: 'ACTIVE', chargesEnabled: true, payoutsEnabled: true,
  detailsSubmitted: true, requirements: [], disabledReason: null, currentDeadline: null,
  bankLast4: '6789', bankName: 'Banco Sandbox',
};

test('Stripe signature verification accepts key rotation and rejects stale or malformed signatures', () => {
  const body = JSON.stringify(stripeEvent());
  assert.equal(verifyStripeWebhookSignature({
    rawBody: body,
    signatureHeader: `t=${timestamp},v1=${signature(body, 'whsec_old')},v1=${signature(body)}`,
    secret,
    nowSeconds: timestamp,
  }), true);
  assert.equal(verifyStripeWebhookSignature({
    rawBody: body,
    signatureHeader: `t=${timestamp},v1=${signature(body)}`,
    secret,
    nowSeconds: timestamp + STRIPE_WEBHOOK_TOLERANCE_SECONDS + 1,
  }), false);
  assert.equal(verifyStripeWebhookSignature({
    rawBody: body, signatureHeader: `t=${timestamp},v1=not-hex`, secret, nowSeconds: timestamp,
  }), false);
});

test('loads the endpoint-specific webhook secret from Secrets Manager without exposing it', async () => {
  let input;
  const config = {
    region: 'us-east-1',
    stripe: { webhookSecretArn: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:connect-webhook' },
  };
  const loadSecret = createStripeWebhookSecretLoader(config, {
    secretsSdk: { GetSecretValueCommand: class { constructor(value) { input = value; } } },
    secretsClient: { async send() { return { SecretString: JSON.stringify({ STRIPE_CONNECT_WEBHOOK_SECRET: secret }) }; } },
  });
  assert.equal(await loadSecret(), secret);
  assert.deepEqual(input, { SecretId: config.stripe.webhookSecretArn });
});

test('account.updated refreshes current Stripe state and commits one identity-bound event', async () => {
  const calls = [];
  const repository = {
    async getProvider(driverSub) {
      calls.push({ operation: 'provider', driverSub });
      return { id: 'provider-1', userId: driverSub, stripeAccountId: 'acct_driver' };
    },
    async applyStripeAccountWebhook(input) {
      calls.push({ operation: 'commit', input });
      return { replayed: false };
    },
  };
  const handler = createStripeConnectWebhookHandler({
    config: { stripe: { expectedLivemode: false } },
    repository,
    stripeConnect: { async getAccount(accountId) { calls.push({ operation: 'stripe', accountId }); return activeAccount; } },
    loadWebhookSecret: async () => secret,
    clock: () => now,
  });
  const result = await handler(apiEvent(stripeEvent()));
  assert.equal(result.statusCode, 200);
  assert.deepEqual(JSON.parse(result.body), { received: true, deduplicated: false });
  assert.deepEqual(calls.map(call => call.operation), ['provider', 'stripe', 'commit']);
  assert.equal(calls[2].input.event.payloadSha256.length, 64);
  assert.equal(calls[2].input.account.status, 'ACTIVE');
});

test('signed live events are acknowledged but ignored by the sandbox without data access', async () => {
  let repositoryCalls = 0;
  const handler = createStripeConnectWebhookHandler({
    config: { stripe: { expectedLivemode: false } },
    repository: { async getProvider() { repositoryCalls += 1; } },
    stripeConnect: {},
    loadWebhookSecret: async () => secret,
    clock: () => now,
  });
  const result = await handler(apiEvent(stripeEvent({ livemode: true })));
  assert.equal(result.statusCode, 200);
  assert.equal(JSON.parse(result.body).reason, 'LIVEMODE_MISMATCH');
  assert.equal(repositoryCalls, 0);
});

test('webhook fails closed for invalid signatures and missing driver bindings', async () => {
  const handler = createStripeConnectWebhookHandler({
    config: { stripe: { expectedLivemode: false } },
    repository: {},
    stripeConnect: {},
    loadWebhookSecret: async () => secret,
    clock: () => now,
  });
  const invalid = await handler(apiEvent(stripeEvent(), `t=${timestamp},v1=${'0'.repeat(64)}`));
  assert.equal(invalid.statusCode, 400);
  const missingBindingEvent = stripeEvent({
    data: { object: { id: 'acct_driver', object: 'account', metadata: {} } },
  });
  const missing = await handler(apiEvent(missingBindingEvent));
  assert.equal(missing.statusCode, 500);
  assert.equal(JSON.parse(missing.body).code, 'WEBHOOK_DRIVER_BINDING_MISSING');
});
