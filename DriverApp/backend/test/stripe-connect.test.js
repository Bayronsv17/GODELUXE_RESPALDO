import assert from 'node:assert/strict';
import test from 'node:test';
import { createStripeConnectAdapter, extractDobFromCurp } from '../src/adapters/stripe-connect.js';

const config = {
  region: 'us-east-1',
  stripe: {
    secretArn: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
    onboardingReturnOrigins: ['https://driver.example'],
    driverBusinessUrl: 'https://godeluxn.com/',
    expectedLivemode: false,
  },
};

test('creates and verifies a setup-only backup card session without charging it', async () => {
  const requests = [];
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_backup' }; } },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (url.endsWith('/v1/customers')) return { ok: true, async json() { return { id: 'cus_driver' }; } };
      if (url.endsWith('/v1/checkout/sessions')) return { ok: true, async json() { return { id: 'cs_test_backup', url: 'https://checkout.stripe.test/setup', expires_at: 1_800_000_000 }; } };
      return { ok: true, async json() { return {
        id: 'cs_test_backup', mode: 'setup', status: 'complete', customer: 'cus_driver', client_reference_id: 'driver-1',
        metadata: { driver_sub: 'driver-1' },
        setup_intent: {
          id: 'seti_backup', object: 'setup_intent', status: 'succeeded', customer: 'cus_driver', metadata: { driver_sub: 'driver-1' },
          payment_method: { id: 'pm_backup', object: 'payment_method', type: 'card', customer: 'cus_driver', card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030 } },
        },
      }; } };
    },
  });
  const customer = await adapter.createBackupCustomer({ driverSub: 'driver-1', email: 'driver@example.com', idempotencyKey: 'customer-1' });
  const session = await adapter.createBackupSetupSession({
    driverSub: 'driver-1', customerId: customer.customerId,
    successUrl: 'https://driver.example/driver/wallet/backup-redirect?status=success&session_id={CHECKOUT_SESSION_ID}',
    cancelUrl: 'https://driver.example/driver/wallet/backup-redirect?status=cancel', idempotencyKey: 'setup-1',
  });
  const evidence = await adapter.confirmBackupSetupSession({ driverSub: 'driver-1', customerId: customer.customerId, sessionId: session.sessionId });

  const setupBody = requests[1].options.body;
  assert.match(setupBody, /mode=setup/);
  assert.match(setupBody, /payment_method_types%5B0%5D=card/);
  assert.doesNotMatch(setupBody, /payment_intent|amount=/);
  assert.equal(requests.some(request => request.url.includes('/payment_intents')), false);
  assert.deepEqual(evidence, {
    sessionId: 'cs_test_backup', setupIntentId: 'seti_backup', customerId: 'cus_driver', paymentMethodId: 'pm_backup',
    brand: 'visa', last4: '4242', expMonth: 12, expYear: 2030,
  });
});

test('creates a native PaymentSheet SetupIntent without persisting or exposing card data', async () => {
  let request;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_native' }; } },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, async json() { return {
        object: 'setup_intent',
        id: 'seti_test_native',
        client_secret: 'seti_test_native_secret_abc123',
        customer: 'cus_driver',
        livemode: false,
        status: 'requires_payment_method',
        usage: 'off_session',
        payment_method_types: ['card'],
        metadata: { driver_sub: 'driver-1', purpose: 'driver_debt_backup' },
      }; } };
    },
  });

  const result = await adapter.createBackupSetupIntent({
    driverSub: 'driver-1', customerId: 'cus_driver', idempotencyKey: 'native-setup-1',
  });
  assert.deepEqual(result, {
    setupIntentId: 'seti_test_native',
    clientSecret: 'seti_test_native_secret_abc123',
    customerId: 'cus_driver',
  });
  assert.equal(request.url, 'https://api.stripe.com/v1/setup_intents');
  assert.equal(request.options.headers['idempotency-key'], 'native-setup-1');
  assert.match(request.options.body, /customer=cus_driver/);
  assert.match(request.options.body, /usage=off_session/);
  assert.match(request.options.body, /payment_method_types%5B0%5D=card/);
  assert.equal(String(request.options.body).includes('client_secret'), false);
  assert.equal(String(request.options.body).includes('pm_'), false);
});

test('confirms only an identity-bound succeeded native SetupIntent', async () => {
  let request;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_native_confirm' }; } },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, async json() { return {
        object: 'setup_intent', id: 'seti_test_native', status: 'succeeded',
        customer: 'cus_driver', livemode: false, usage: 'off_session',
        metadata: { driver_sub: 'driver-1', purpose: 'driver_debt_backup' },
        payment_method: {
          object: 'payment_method', id: 'pm_test_native', type: 'card', customer: 'cus_driver', livemode: false,
          card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030 },
        },
      }; } };
    },
  });
  const result = await adapter.confirmBackupSetupIntent({
    driverSub: 'driver-1', customerId: 'cus_driver', setupIntentId: 'seti_test_native',
  });
  assert.deepEqual(result, {
    setupIntentId: 'seti_test_native', customerId: 'cus_driver', paymentMethodId: 'pm_test_native',
    brand: 'visa', last4: '4242', expMonth: 12, expYear: 2030,
  });
  assert.match(request.url, /\/v1\/setup_intents\/seti_test_native\?/);
  assert.match(request.url, /expand%5B0%5D=payment_method/);
});

test('rejects a native SetupIntent with another driver metadata binding', async () => {
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_native_reject' }; } },
    fetchImpl: async () => ({ ok: true, async json() { return {
      object: 'setup_intent', id: 'seti_test_native', status: 'succeeded', customer: 'cus_driver',
      livemode: false, usage: 'off_session', metadata: { driver_sub: 'other-driver', purpose: 'driver_debt_backup' },
      payment_method: { object: 'payment_method', id: 'pm_test_native', type: 'card', customer: 'cus_driver', livemode: false, card: { brand: 'visa', last4: '4242' } },
    }; } }),
  });
  await assert.rejects(
    adapter.confirmBackupSetupIntent({ driverSub: 'driver-1', customerId: 'cus_driver', setupIntentId: 'seti_test_native' }),
    error => error.code === 'STRIPE_BACKUP_CONFIRM_FAILED',
  );
});

test('Stripe Accounts v2 onboarding stays backend-only and normalizes expiry to ISO', async () => {
  const requests = [];
  const adapter = createStripeConnectAdapter(config, {
    secretsSdk: { GetSecretValueCommand: class { constructor(input) { this.input = input; } } },
    secretsClient: { async send() { return { SecretString: JSON.stringify({ STRIPE_SECRET_KEY: 'sk_test_value' }) }; } },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, async json() { return {
        object: 'v2.core.account_link', account: 'acct_test', url: 'https://connect.stripe.test/link', expires_at: '2027-01-15T08:00:00.000Z',
      }; } };
    },
  });
  const result = await adapter.createOnboardingLink({
    accountId: 'acct_test',
    returnUrl: 'https://driver.example/driver/wallet/redirect?status=success',
    refreshUrl: 'https://driver.example/driver/wallet/redirect?status=refresh',
    idempotencyKey: 'driver:key',
  });
  assert.equal(result.expiresAt, '2027-01-15T08:00:00.000Z');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.stripe.com/v2/core/account_links');
  assert.equal(requests[0].options.headers['idempotency-key'], 'driver:key');
  assert.equal(requests[0].options.headers['stripe-version'], '2026-07-29.dahlia');
  assert.equal(requests[0].options.headers['content-type'], 'application/json');
  const onboardingBody = JSON.parse(requests[0].options.body);
  assert.deepEqual(onboardingBody.use_case.account_onboarding.configurations, ['recipient']);
  assert.equal(onboardingBody.use_case.account_onboarding.collection_options.fields, 'eventually_due');
  assert.equal(onboardingBody.use_case.account_onboarding.return_url, 'https://driver.example/driver/wallet/redirect?status=success');
  assert.equal(String(requests[0].options.body).includes('sk_test_value'), false);
});

test('Stripe onboarding rejects origins outside the configured callback host', async () => {
  const adapter = createStripeConnectAdapter(config, {
    secretsSdk: { GetSecretValueCommand: class { constructor(input) { this.input = input; } } },
    secretsClient: { async send() { throw new Error('should not load secret'); } },
    fetchImpl: async () => { throw new Error('should not fetch'); },
  });
  await assert.rejects(adapter.createOnboardingLink({
    accountId: 'acct_test',
    returnUrl: 'https://evil.example/return',
    refreshUrl: 'https://driver.example/refresh',
    idempotencyKey: 'driver:key',
  }), error => error.code === 'ONBOARDING_REDIRECT_NOT_ALLOWED');
});

const financialProfile = { birthDate: '1990-12-25', rfc: 'GARC901225AB8', addressLine1: 'Calle de prueba 1', addressLine2: '', state: 'Nayarit', postalCode: '63000' };
const driverProfile = { firstName: 'Ana', lastName: 'Garcia', phone: '+523111234567', city: 'Tepic', curp: 'GARC901225HMCRRX03', financialProfile, stripeAgreementAcceptance: { date: 1700000000, ip: '192.0.2.1', version: 'connect-mx-2026-09-15' } };
test('creates new accounts only through v2 with application collection and no Express dashboard', async () => {
  const requests = [];
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_value' }; } },
    fetchImpl: async (url, options) => { requests.push({ url, options }); return { ok: true, async json() { return { id: 'acct_created', object: 'v2.core.account', livemode: false, dashboard: 'none', applied_configurations: ['recipient'], defaults: { responsibilities: { requirements_collector: 'application' } }, metadata: { driver_sub: 'driver-sub' } }; } }; },
  });
  assert.deepEqual(await adapter.createAccount({ driverSub: 'driver-sub', email: 'driver@example.test', profile: driverProfile, idempotencyKey: 'custom:driver-sub' }), { accountId: 'acct_created' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.stripe.com/v2/core/accounts');
  const body = JSON.parse(requests[0].options.body);
  assert.equal(body.dashboard, 'none');
  assert.equal(body.defaults.responsibilities.losses_collector, 'application');
  assert.equal(body.defaults.responsibilities.fees_collector, 'application');
  assert.equal(body.identity.country, 'mx');
  assert.equal(body.contact_email, 'driver@example.test');
  assert.equal(body.contact_phone, driverProfile.phone);
  assert.equal(body.display_name, 'Ana Garcia');
  assert.equal(body.identity.individual.given_name, 'Ana');
  assert.equal(body.identity.individual.surname, 'Garcia');
  assert.equal(body.identity.individual.address.line1, financialProfile.addressLine1);
  assert.equal(body.identity.individual.address.country, 'MX');
  assert.deepEqual(body.identity.individual.date_of_birth, { year: 1990, month: 12, day: 25 });
  assert.deepEqual(body.identity.individual.id_numbers, [{ type: 'mx_rfc', value: financialProfile.rfc }]);
  assert.equal(body.defaults.profile.business_url, 'https://godeluxn.com/');
  assert.equal(body.identity.attestations.terms_of_service.account.ip, '192.0.2.1');
  assert.equal(body.identity.attestations.terms_of_service.account.date, new Date(1700000000000).toISOString());
  assert.equal(requests[0].options.headers['idempotency-key'], 'custom:driver-sub');

});
test('rejects incomplete registration before contacting Stripe', async () => {
  const adapter = createStripeConnectAdapter(config, { fetchImpl: async () => { throw Error('must not fetch'); } });
  await assert.rejects(adapter.createAccount({ driverSub: 'driver-sub', email: 'driver@example.test', profile: {} }), error => error.code === 'FINANCIAL_PROFILE_REQUIRED');
});

test('never creates an account with missing personal data or recorded consent', async () => {
  const adapter = createStripeConnectAdapter(config, { fetchImpl: async () => { assert.fail('must not contact Stripe'); } });
  for (const field of ['firstName', 'lastName', 'phone', 'city', 'curp']) {
    for (const value of ['', '   ', null, undefined]) {
      await assert.rejects(adapter.createAccount({ driverSub: 'driver-sub', email: 'driver@example.test', profile: { ...driverProfile, [field]: value } }));
    }
  }
  await assert.rejects(adapter.createAccount({ driverSub: 'driver-sub', email: '   ', profile: driverProfile }));
  await assert.rejects(adapter.createAccount({ driverSub: 'driver-sub', email: 'driver@example.test', profile: { ...driverProfile, stripeAgreementAcceptance: null } }), error => error.code === 'STRIPE_AGREEMENT_REQUIRED');
});

test('Stripe ID rejection returns a clear RFC error without provider text or PII', async () => {
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_value' }; } },
    fetchImpl: async () => ({ ok: false, status: 400, async json() { return { error: { code: 'id_number_invalid', param: 'identity.individual.id_numbers[0].value', message: 'That ID number does not appear to be valid: GARC901225AB8' } }; } }),
  });
  await assert.rejects(adapter.createAccount({ driverSub: 'driver-sub', email: 'driver@example.test', profile: driverProfile }), error => {
    assert.equal(error.statusCode, 400);
    assert.equal(error.details.field, 'rfc');
    assert.match(error.message, /RFC personal de 13 caracteres/);
    assert.doesNotMatch(error.message, /That ID|GARC901225AB8/);
    return true;
  });
});

test('v2 failure never falls back to blocked v1 creation', async () => {
  const urls = [];
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_value' }; } },
    fetchImpl: async url => { urls.push(url); return { ok: false, status: 400, async json() { return { error: { code: 'invalid_request', message: 'Rejected' } }; } }; },
  });
  await assert.rejects(adapter.createAccount({ driverSub: 'driver-sub', email: 'driver@example.test', profile: driverProfile, idempotencyKey: 'custom:driver-sub' }));
  assert.deepEqual(urls, ['https://api.stripe.com/v2/core/accounts']);
});

test('a conflicting creation retry recovers the existing driver account without another POST or a new key', async () => {
  const requests = [];
  const existing = { id: 'acct_recovered123', object: 'v2.core.account', livemode: false, dashboard: 'none', applied_configurations: ['recipient'], defaults: { responsibilities: { requirements_collector: 'application' } }, identity: { country: 'mx', entity_type: 'individual' }, metadata: { driver_sub: 'driver-sub' } };
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_value' }; } },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (options.method === 'POST') return { ok: false, status: 400, async json() { return { error: { code: 'idempotency_error' } }; } };
      return { ok: true, async json() { return url.includes('/accounts/acct_') ? existing : { data: [existing], next_page_url: null }; } };
    },
  });
  assert.deepEqual(await adapter.createAccount({ driverSub: 'driver-sub', email: 'driver@example.test', profile: driverProfile, idempotencyKey: 'connect-custom-v1:driver-sub' }), { accountId: existing.id });
  assert.deepEqual(requests.map(request => request.options.method), ['POST', 'GET', 'GET']);
  assert.equal(requests[0].options.headers['idempotency-key'], 'connect-custom-v1:driver-sub');
});
test('a deleted prior account uses a durable new creation key after a complete recovery lookup', async () => {
  const requests = [];
  let reserves = 0;
  const reservedKey = 'connect-recovery-v1:00000000-0000-4000-8000-000000000001';
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_value' }; } },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (options.method === 'GET') return { ok: true, async json() { return { data: [], next_page_url: null }; } };
      if (options.headers['idempotency-key'] !== reservedKey) return { ok: false, status: 400, async json() { return { error: { code: 'idempotency_error' } }; } };
      return { ok: true, async json() { return { id: 'acct_created123', object: 'v2.core.account', livemode: false, dashboard: 'none', applied_configurations: ['recipient'], defaults: { responsibilities: { requirements_collector: 'application' } }, metadata: { driver_sub: 'driver-sub' } }; } };
    },
  });
  const input = { driverSub: 'driver-sub', email: 'driver@example.test', profile: driverProfile, idempotencyKey: 'connect-custom-v1:driver-sub', reserveCreation: async fingerprint => { assert.match(fingerprint, /^[a-f0-9]{64}$/); reserves++; return reservedKey; } };
  assert.equal((await adapter.createAccount(input)).accountId, 'acct_created123');
  assert.equal((await adapter.createAccount(input)).accountId, 'acct_created123');
  assert.equal(reserves, 2);
  assert.deepEqual(requests.map(item => item.options.method), ['POST', 'GET', 'POST', 'POST', 'GET', 'POST']);
  const creates = requests.filter(item => item.options.headers['idempotency-key'] === reservedKey);
  assert.equal(creates[0].options.body, creates[1].options.body);
  assert.equal(JSON.parse(creates[0].options.body).identity.individual.id_numbers[0].value, financialProfile.rfc);
});

test('a conflicting durable reservation prevents a new Stripe POST', async () => {
  let posts = 0;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_value' }; } },
    fetchImpl: async (_url, options) => {
      if (options.method === 'GET') return { ok: true, async json() { return { data: [], next_page_url: null }; } };
      posts++; return { ok: false, status: 400, async json() { return { error: { code: 'idempotency_error' } }; } };
    },
  });
  const blocked = new Error('another creation is pending');
  await assert.rejects(adapter.createAccount({ driverSub: 'driver-sub', email: 'driver@example.test', profile: driverProfile, idempotencyKey: 'old', reserveCreation: async () => { throw blocked; } }), error => error === blocked);
  assert.equal(posts, 1);
});

test('does not silently convert existing Express account or accept terms on its behalf', async () => {
  let calls = 0;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_value' }; } },
    fetchImpl: async () => { calls++; return { ok: true, async json() { return { id: 'acct_old', controller: { requirement_collection: 'stripe', stripe_dashboard: { type: 'express' } }, metadata: { driver_sub: 'driver-sub' } }; } }; },
  });
  await assert.rejects(adapter.updateDriverVerification({ accountId: 'acct_old', driverSub: 'driver-sub', profile: driverProfile }), error => error.code === 'STRIPE_CUSTOM_MIGRATION_REQUIRED');
  assert.equal(calls, 1);
});

test('creates a least-privilege embedded AccountSession without disabling Stripe authentication', async () => {
  let request;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_session' }; } },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, async json() { return {
        object: 'account_session', account: 'acct_driver', client_secret: 'ek_test_ephemeral',
        expires_at: 2_000_000_000, livemode: false,
        components: {
          account_onboarding: {
            enabled: true,
            features: { disable_stripe_user_authentication: false },
          },
        },
      }; } };
    },
  });
  const result = await adapter.createAccountSession({ accountId: 'acct_driver' });
  assert.equal(result.accountId, 'acct_driver');
  assert.equal(result.clientSecret, 'ek_test_ephemeral');
  assert.equal(result.expiresAt, new Date(2_000_000_000 * 1000).toISOString());
  assert.equal(request.url, 'https://api.stripe.com/v1/account_sessions');
  assert.equal(request.options.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.match(request.options.body, /account=acct_driver/);
  assert.match(request.options.body, /components%5Baccount_onboarding%5D%5Benabled%5D=true/);
  assert.equal(String(request.options.body).includes('client_secret'), false);
});

test('rejects an AccountSession that enables extra components or disables Stripe authentication', async () => {
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_session' }; } },
    fetchImpl: async () => ({ ok: true, async json() { return {
      object: 'account_session', account: 'acct_driver', client_secret: 'ek_test_ephemeral',
      expires_at: 2_000_000_000, livemode: false,
      components: {
        account_onboarding: { enabled: true, features: { disable_stripe_user_authentication: true } },
        payouts: { enabled: true },
      },
    }; } }),
  });
  await assert.rejects(
    adapter.createAccountSession({ accountId: 'acct_driver' }),
    error => error.code === 'STRIPE_CONNECT_SESSION_FAILED',
  );
});

test('refreshes Accounts v2 recipient capabilities, requirements, and bank summary', async () => {
  const requests = [];
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_account' }; } },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      assert.equal(options.headers.authorization, 'Bearer sk_test_account');
      if (url.includes('/v2/core/accounts/')) return { ok: true, async json() { return {
        id: 'acct_driver', object: 'v2.core.account', livemode: false,
        applied_configurations: ['recipient'],
        configuration: { recipient: { capabilities: { stripe_balance: {
          stripe_transfers: { status: 'active', status_details: [] },
          payouts: { status: 'restricted', status_details: [{ code: 'requirements_past_due', resolution: 'provide_info' }] },
        } } } },
        requirements: { entries: [
          { id: 'req_document', description: 'individual.verification.document', impact: { restricts_capabilities: { deadline: { at: '2027-01-16T08:00:00.000Z' } } } },
          { id: 'req_address', description: 'individual.address.city' },
        ] },
      }; } };
      return { ok: true, async json() { return {
        object: 'list', data: [{ object: 'bank_account', last4: '6789', bank_name: 'Banco Sandbox' }], has_more: false,
      }; } };
    },
  });

  assert.deepEqual(await adapter.getAccount('acct_driver'), {
    accountId: 'acct_driver', status: 'RESTRICTED', chargesEnabled: false, payoutsEnabled: false,
    detailsSubmitted: false,
    requirements: ['individual.verification.document', 'individual.address.city'],
    disabledReason: 'requirements_past_due',
    currentDeadline: '2027-01-16T08:00:00.000Z',
      bankLast4: '6789', bankAccountId: null, bankName: 'Banco Sandbox',
  });
  assert.match(requests[0].url, /\/v2\/core\/accounts\/acct_driver\?/);
  assert.match(requests[0].url, /include%5B0%5D=configuration.recipient/);
  assert.equal(requests[0].options.headers['stripe-version'], '2026-07-29.dahlia');
  assert.equal(requests[1].url, 'https://api.stripe.com/v1/accounts/acct_driver/external_accounts?object=bank_account&limit=10');
});

test('keeps weekly platform transfers compatible with Stripe-managed Accounts v2 bank arrival', async () => {
  let contacted = false;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_schedule' }; } },
    fetchImpl: async () => { contacted = true; throw new Error('must not contact Stripe'); },
  });
  assert.deepEqual(await adapter.ensureAutomaticPayouts('acct_driver'), {
    accountId: 'acct_driver', interval: 'stripe_managed',
  });
  assert.equal(contacted, false);
});

test('switches a connected account to platform-managed bank payouts', async () => {
  let request;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_schedule' }; } },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, async json() { return { payments: { payouts: { schedule: { interval: 'manual' } } } }; } };
    },
  });

  assert.deepEqual(await adapter.ensurePlatformManagedPayouts('acct_driver'), {
    accountId: 'acct_driver', interval: 'manual',
  });
  assert.equal(request.url, 'https://api.stripe.com/v1/balance_settings');
  assert.equal(request.options.headers['stripe-account'], 'acct_driver');
  assert.match(request.options.body, /interval%5D=manual/);
});

test('lists actual connected-account bank payouts with a Stripe cursor', async () => {
  let request;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_payouts' }; } },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, async json() { return {
        data: [
          { id: 'po_paid', amount: 8800, currency: 'mxn', status: 'paid', created: 1_800_000_000, arrival_date: 1_800_086_400, destination: { id: 'ba_1', last4: '7897', bank_name: 'STRIPE TEST BANK' } },
          { id: 'po_usd', amount: 5000, currency: 'usd', status: 'paid', created: 1_800_050_000 },
          { id: 'po_failed', amount: 7000, currency: 'mxn', status: 'failed', created: 1_800_100_000, failure_code: 'account_closed' },
        ],
        has_more: true,
      }; } };
    },
  });

  const result = await adapter.listPayouts({ accountId: 'acct_driver', limit: 2, nextToken: 'po_before' });
  assert.equal(request.options.headers['stripe-account'], 'acct_driver');
  assert.match(request.url, /limit=2/);
  assert.match(request.url, /starting_after=po_before/);
  assert.match(request.url, /expand%5B%5D=data.destination/);
  assert.equal(result.nextToken, 'po_failed');
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].status, 'PAID');
  assert.equal(result.items[0].paidAt, null);
  assert.equal(result.items[0].estimatedArrivalAt, new Date(1_800_086_400 * 1000).toISOString());
  assert.equal(result.items[0].destinationLast4, '7897');
  assert.equal(result.items[0].destinationBankName, 'STRIPE TEST BANK');
  assert.equal(result.items[1].failureReason, 'account_closed');
});

test('creates an idempotent transfer without exposing the backend secret in its body', async () => {
  let request;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_transfer' }; } },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, async json() { return {
        id: 'tr_weekly', destination: 'acct_driver', amount: 8800, currency: 'mxn',
        transfer_group: 'payout-1', reversed: false, amount_reversed: 0,
      }; } };
    },
  });

  const result = await adapter.createTransfer({
    accountId: 'acct_driver', amountCents: 8800, currency: 'MXN', idempotencyKey: 'weekly:driver:2026-09-07',
    transferGroup: 'payout-1', metadata: { providerUserId: 'driver-1', payoutId: 'weekly-driver-1-2026-09-07' },
  });
  assert.deepEqual(result, { transferId: 'tr_weekly', accountId: 'acct_driver', amountCents: 8800, currency: 'MXN', reconciled: false });
  assert.equal(request.url, 'https://api.stripe.com/v1/transfers');
  assert.equal(request.options.headers['idempotency-key'], 'weekly:driver:2026-09-07');
  assert.match(request.options.body, /destination=acct_driver/);
  assert.match(request.options.body, /transfer_group=payout-1/);
  assert.equal(request.options.body.includes('sk_test_transfer'), false);
});

test('creates an idempotent connected-account bank payout with canonical evidence', async () => {
  let request;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_payout' }; } },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, async json() { return {
        id: 'po_weekly', amount: 8800, currency: 'mxn', status: 'pending',
        metadata: { canonical_payout_id: 'WEEKLY#2026-09-07#driver-1', transfer_id: 'tr_weekly' },
      }; } };
    },
  });

  const result = await adapter.createPayout({
    accountId: 'acct_driver', amountCents: 8800, currency: 'MXN',
    canonicalPayoutId: 'WEEKLY#2026-09-07#driver-1', transferId: 'tr_weekly',
    destinationLast4: '7897',
    idempotencyKey: 'weekly-bank-payout:WEEKLY#2026-09-07#driver-1',
  });

  assert.deepEqual(result, {
    payoutId: 'po_weekly', accountId: 'acct_driver', amountCents: 8800,
    currency: 'MXN', status: 'pending', reconciled: false,
  });
  assert.equal(request.url, 'https://api.stripe.com/v1/payouts');
  assert.equal(request.options.headers['stripe-account'], 'acct_driver');
  assert.equal(request.options.headers['idempotency-key'], 'weekly-bank-payout:WEEKLY#2026-09-07#driver-1');
  assert.match(request.options.body, /source_type=card/);
  assert.match(request.options.body, /destination_last4%5D=7897/);
  assert.equal(request.options.body.includes('sk_test_payout'), false);
});

test('reconciles an existing connected-account bank payout before retrying', async () => {
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_payout' }; } },
    fetchImpl: async () => ({ ok: true, async json() { return {
      data: [{
        id: 'po_existing', amount: 8800, currency: 'mxn', status: 'in_transit',
        metadata: { canonical_payout_id: 'WEEKLY#2026-09-07#driver-1' },
      }],
      has_more: false,
    }; } }),
  });

  assert.deepEqual(await adapter.findPayout({
    accountId: 'acct_driver', amountCents: 8800, currency: 'MXN',
    canonicalPayoutId: 'WEEKLY#2026-09-07#driver-1',
  }), {
    payoutId: 'po_existing', accountId: 'acct_driver', amountCents: 8800,
    currency: 'MXN', status: 'in_transit', reconciled: true,
  });
});

test('reconciles a transfer by its unique group before any retry can create money movement', async () => {
  let request;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_reconcile' }; } },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, async json() { return { data: [{
        id: 'tr_existing', destination: 'acct_driver', amount: 8800, currency: 'mxn',
        transfer_group: 'WEEKLY#2026-09-07#driver-1', reversed: false, amount_reversed: 0,
      }], has_more: false }; } };
    },
  });
  assert.deepEqual(await adapter.findTransfer({
    accountId: 'acct_driver', amountCents: 8800, currency: 'MXN', transferGroup: 'WEEKLY#2026-09-07#driver-1',
  }), {
    transferId: 'tr_existing', accountId: 'acct_driver', amountCents: 8800, currency: 'MXN', reconciled: true,
  });
  assert.match(request.url, /destination=acct_driver/);
  assert.match(request.url, /transfer_group=WEEKLY%232026-09-07%23driver-1/);
  assert.equal(request.options.method, 'GET');
});

test('never treats a reversed Stripe transfer as a successful payout retry', async () => {
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_reversed' }; } },
    fetchImpl: async () => ({ ok: true, async json() { return { data: [{
      id: 'tr_reversed', destination: 'acct_driver', amount: 8800, currency: 'mxn',
      transfer_group: 'payout-1', reversed: true, amount_reversed: 8800,
    }], has_more: false }; } }),
  });
  await assert.rejects(
    adapter.findTransfer({ accountId: 'acct_driver', amountCents: 8800, currency: 'MXN', transferGroup: 'payout-1' }),
    error => error.code === 'STRIPE_TRANSFER_REVERSED',
  );
});

test('reads only the requested currency from the connected Stripe balance', async () => {
  let request;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_balance' }; } },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, async json() { return {
        available: [{ amount: 5000, currency: 'mxn' }, { amount: 100, currency: 'usd' }],
        pending: [{ amount: 3800, currency: 'mxn' }],
      }; } };
    },
  });
  assert.deepEqual(await adapter.getBalance('acct_driver', 'MXN'), {
    availableCents: 5000, pendingCents: 3800, currency: 'MXN',
  });
  assert.equal(request.url, 'https://api.stripe.com/v1/balance');
  assert.equal(request.options.headers['stripe-account'], 'acct_driver');
});

test('reads the net platform balance before reserving a weekly transfer', async () => {
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_balance' }; } },
    fetchImpl: async () => ({ ok: true, async json() { return {
      available: [
        { amount: 61_809, currency: 'mxn' },
        { amount: 50_000, currency: 'usd' },
      ],
    }; } }),
  });

  assert.deepEqual(await adapter.getPlatformBalance('MXN'), { availableCents: 61_809, currency: 'MXN' });
});

test('keeps the cached Stripe secret scoped to one adapter instance', async () => {
  const used = [];
  const makeAdapter = secret => createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: secret }; } },
    fetchImpl: async (url, options) => {
      used.push(options.headers.authorization);
      if (url.includes('/v2/core/accounts/')) return { ok: true, async json() { return {
        id: 'acct_driver', object: 'v2.core.account', livemode: false, applied_configurations: ['recipient'],
        configuration: { recipient: { capabilities: { stripe_balance: {
          stripe_transfers: { status: 'pending', status_details: [] }, payouts: { status: 'pending', status_details: [] },
        } } } }, requirements: { entries: [] },
      }; } };
      return { ok: true, async json() { return { data: [], has_more: false }; } };
    },
  });
  await makeAdapter('sk_test_first').getAccount('acct_driver');
  await makeAdapter('sk_test_second').getAccount('acct_driver');
  assert.deepEqual(used, ['Bearer sk_test_first', 'Bearer sk_test_first', 'Bearer sk_test_second', 'Bearer sk_test_second']);
});

test('fails before contacting Stripe when the secret mode conflicts with the stack', async () => {
  let contacted = false;
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_live_wrong_environment' }; } },
    fetchImpl: async () => { contacted = true; throw new Error('must not contact Stripe'); },
  });

  await assert.rejects(
    adapter.getAccount('acct_driver'),
    error => error.code === 'STRIPE_MODE_MISMATCH',
  );
  assert.equal(contacted, false);
});

test('extractDobFromCurp extracts valid date of birth', () => {
  assert.deepEqual(extractDobFromCurp('LOAA000101HDFLBSA4'), { day: 1, month: 1, year: 2000 });
  assert.deepEqual(extractDobFromCurp('GARC901225HMCRRX01'), { day: 25, month: 12, year: 1990 });
  assert.equal(extractDobFromCurp('invalid'), null);
});

test('attaches CLABE without inventing activation or accepting terms', async () => {
  const requests = [];
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_bank' }; } },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (url.includes('/external_accounts')) {
        return { ok: true, async json() { return {
          id: 'ba_test123', object: 'bank_account', account: 'acct_driver', last4: '1234',
        }; } };
      }
      return { ok: true, async json() { return { id: 'acct_driver' }; } };
    },
  });

  const result = await adapter.attachBankAccount({
    accountId: 'acct_driver',
    clabe: '012180015678901234',
    driverSub: 'driver-1',
    clientIp: '192.168.1.1',
    idempotencyKey: 'bank-idem-1',
  });

  assert.equal(result.accountId, 'acct_driver');
  assert.equal(result.last4, '1234');
  assert.equal(result.status, 'LINKED');
  assert.match(requests[0].options.body, /account_number%5D=012180015678901234/);
  assert.match(requests[0].options.body, /default_for_currency=true/);
});

test('uploads separate INE sides and attaches both Stripe file IDs to the connected account', async () => {
  const requests = [];
  let fileNumber = 0;
  const account = (verificationStatus = undefined) => ({
    id: 'acct_driver', country: 'MX', business_type: 'individual',
    metadata: { driver_sub: 'driver-1' },
    controller: { requirement_collection: 'application' },
    requirements: verificationStatus
      ? { pending_verification: ['individual.verification.document'] }
      : { currently_due: ['individual.verification.document'] },
    individual: verificationStatus ? { verification: { status: verificationStatus } } : undefined,
    payouts_enabled: false,
  });
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_identity' }; } },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (url === 'https://files.stripe.com/v1/files') {
        fileNumber += 1;
        const fileId = `file_${fileNumber}`;
        return { ok: true, async json() { return { object: 'file', purpose: 'identity_document', id: fileId }; } };
      }
      if (options.method === 'POST') return { ok: true, async json() { return account('pending'); } };
      return { ok: true, async json() { return account(); } };
    },
  });
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

  const result = await adapter.submitIdentityDocument({
    accountId: 'acct_driver', driverSub: 'driver-1',
    front: jpeg, back: jpeg, idempotencyKey: 'identity-1',
  });

  assert.equal(result.submitted, true);
  assert.equal(result.status, 'PENDING');
  const uploads = requests.filter(request => request.url === 'https://files.stripe.com/v1/files');
  assert.equal(uploads.length, 2);
  assert.deepEqual(uploads.map(request => request.options.headers['idempotency-key']), ['identity-1:front', 'identity-1:back']);
  assert.deepEqual(uploads.map(request => request.options.body.get('file').name), ['identity-front.jpg', 'identity-back.jpg']);
  const attached = requests.find(request => request.options.method === 'POST' && request.url.includes('/v1/accounts/'));
  const form = new URLSearchParams(attached.options.body);
  assert.equal(form.get('individual[verification][document][front]'), 'file_1');
  assert.equal(form.get('individual[verification][document][back]'), 'file_2');
});

test('does not upload the same saved ID after Stripe already has a document', async () => {
  const requests = [];
  const adapter = createStripeConnectAdapter(config, {
    secretsClient: { async send() { return { SecretString: 'sk_test_identity' }; } },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, async json() { return {
        id: 'acct_driver', country: 'MX', business_type: 'individual',
        metadata: { driver_sub: 'driver-1' }, controller: { requirement_collection: 'application' },
        requirements: { currently_due: ['individual.verification.document'] },
        individual: { verification: { document: { front: 'file_existing_front', back: 'file_existing_back' } } },
      }; } };
    },
  });
  const result = await adapter.submitIdentityDocument({
    accountId: 'acct_driver', driverSub: 'driver-1',
    front: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), back: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    idempotencyKey: 'identity-repeat',
  });
  assert.equal(result.submitted, false);
  assert.equal(result.documentAttached, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.method, 'GET');
});
