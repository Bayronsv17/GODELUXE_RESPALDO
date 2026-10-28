import assert from 'node:assert/strict';
import test from 'node:test';
import { DriverService } from '../src/service.js';

const tables = Object.fromEntries(['order','car','user','provider','profile','payout','balance','balanceMovement','message','adminNotification','sosAlert','lock','runtime','audit','idempotency','tripHistory','eventOutbox','locationOutbox','offerDecline'].map(name => [name, `test-${name}`]));

class MemoryRepository {
  constructor() {
    this.provider = {
      id: 'p-1', userId: 'driver-1', status: 'APPROVED', isBlocked: false,
      stripeAccountStatus: 'ACTIVE', stripePayoutsEnabled: true, stripeBackupMethodStatus: 'ACTIVE',
    };
    this.car = { latitude: 21.5, longitude: -104.9, id: 'car-1', userId: 'driver-1', type: 'DELUXE', isActive: true, orderID: null };
    this.order = { originLatitude: 21.5, originLongitude: -104.9, id: 'order-1', status: 'PENDING', type: 'DELUXE', paymentProvider: 'CARD', paymentStatus: 'AUTHORIZED', paymentIntentId: 'pi_test', carId: null, createdAt: '2026-02-03T04:05:06.000Z' };
    this.balance = null;
    this.messages = [];
    this.profile = null;
    this.lock = null; this.idempotency = new Map(); this.transactions = [];
  }
  async getProvider() { return this.provider; }
  async getWallet(_driverSub, provider) {
    return {
      availableCents: 0, pendingCents: 0, cashCommissionDueCents: 0, currency: 'MXN', isBlocked: false,
      account: {
        status: provider.stripeAccountStatus ?? 'NOT_CONNECTED',
        chargesEnabled: provider.stripeChargesEnabled === true,
        payoutsEnabled: provider.stripePayoutsEnabled === true,
      },
    };
  }
  async getCar() { return { ...this.car }; }
  async listCarsByDriver(driverSub) { return this.car?.userId === driverSub ? [{ ...this.car }] : []; }
  async getOrder() { return { ...this.order }; }
  async getDriverLock() { return this.lock && { ...this.lock }; }
  async getDriverBalance() { return this.balance && { ...this.balance }; }
  async listOffers(_driverSub, query) { return { items: [], nextToken: null, query }; }
  async listMessages(orderId, query) { return { items: this.messages.filter(item => item.orderId === orderId), nextToken: null, query }; }
  async getDriverProfile() { return this.profile; }
  async getIdempotency(sub, key) { return this.idempotency.get(`${sub}#${key}`) ?? null; }
  async executeTransaction(plan) {
    if (plan.operation === 'CLAIM_TRIP') {
      if (this.order.status !== 'PENDING' || this.order.carId || this.car.orderID || this.lock) throw Object.assign(new Error(), { code: 'TRANSACTION_CONFLICT' });
      this.order = { ...this.order, status: 'ACCEPTED', carId: this.car.id };
      this.car = { ...this.car, isActive: true, orderID: this.order.id };
      this.lock = { driverSub: 'driver-1', orderId: this.order.id, carId: this.car.id };
    }
    if (plan.operation === 'TRANSITION_TRIP') {
      const expected = plan.transactItems[1].Update.ExpressionAttributeValues[':fromStatus'];
      if (this.order.status !== expected) throw Object.assign(new Error(), { code: 'TRANSACTION_CONFLICT' });
      this.order.status = plan.result.status;
      if (['COMPLETED', 'CANCELLED'].includes(plan.result.status)) { this.car.orderID = null; this.car.isActive = false; this.lock = null; }
    }
    if (plan.operation === 'UPSERT_DRIVER_PROFILE') this.profile = plan.result.profile;
    if (plan.operation === 'PROVISION_DRIVER_CAR') this.car = { ...plan.result.car };
    if (plan.operation === 'COMPLETE_DRIVER_ONBOARDING') {
      this.provider = { id: plan.result.providerId, userId: plan.result.userId, status: plan.result.status };
    }
    this.idempotency.set(`driver-1#${plan.transactItems[0].Put.Item.scopeKey.split('#').slice(1).join('#')}`, {
      operation: plan.operation, result: plan.result,
    });
    this.transactions.push(plan);
  }
  async recordIdempotency(sub, key, operation, result) { this.idempotency.set(`${sub}#${key}`, { operation, result }); }
}

const serviceFor = repository => new DriverService({ repository, tables, clock: () => new Date('2026-02-03T04:05:06.000Z') });

test('a card offer cannot be claimed before its payment is ready, then succeeds with the same command', async () => {
  for (const fields of [
    { paymentProvider: null }, { paymentStatus: null },
    { paymentStatus: 'REQUIRES_PAYMENT_METHOD' }, { paymentStatus: 'CANCELLED' },
    { paymentStatus: 'REFUNDED' }, { paymentIntentId: null }, { paymentIntentId: ' ' },
  ]) {
    const repository = new MemoryRepository();
    const ready = { ...repository.order };
    Object.assign(repository.order, fields);
    const service = serviceFor(repository);
    const command = { carId: 'car-1', idempotencyKey: 'payment-readiness' };
    await assert.rejects(service.claimTrip('driver-1', 'order-1', command), error => error.code === 'ORDER_PAYMENT_UNRESOLVED');
    assert.equal(repository.transactions.length, 0);
    repository.order = ready;
    assert.equal((await service.claimTrip('driver-1', 'order-1', command)).status, 'ACCEPTED');
  }
});

test('offer discovery derives compatibility from the owned active Car', async () => {
  const repository = new MemoryRepository();
  const result = await serviceFor(repository).listOffers('driver-1', {
    carId: 'car-1', vehicleTier: 'DELUXE', limit: 20,
  });
  assert.equal(result.query.vehicleTier, 'Go Deluxe');
  await assert.rejects(serviceFor(repository).listOffers('driver-1', {
    carId: 'car-1', vehicleTier: 'Go Taxi', limit: 20,
  }), error => error.code === 'SERVICE_TIER_OVERRIDE_BLOCKED');
});

test('vehicle provisioning is restricted to approved drivers and returns one canonical Car', async () => {
  const repository = new MemoryRepository();
  repository.car = null;
  const service = serviceFor(repository);
  const result = await service.provisionDriverCar('driver-1', {
    vehicleTier: 'DELUXE', latitude: 21.5, longitude: -104.9, idempotencyKey: 'car-1',
  });
  assert.equal(result.car.id, 'driver-1');
  assert.equal(result.car.isActive, false);
  assert.equal(result.created, true);

  const replay = await service.provisionDriverCar('driver-1', {
    vehicleTier: 'Go Deluxe', idempotencyKey: 'car-2',
  });
  assert.equal(replay.car.id, 'driver-1');
  assert.equal(replay.created, false);

  repository.provider.status = 'PENDING_APPROVAL';
  await assert.rejects(
    service.provisionDriverCar('driver-1', { vehicleTier: 'Go Select', idempotencyKey: 'car-3' }),
    error => error.code === 'DRIVER_NOT_APPROVED',
  );
});

test('onboarding derives Provider identity from sub and requires the private profile', async () => {
  const repository = new MemoryRepository();
  repository.provider = null;
  repository.profile = {
    driverSub: 'driver-1', userId: 'driver-1', firstName: 'Ada', lastName: 'Lovelace',
    phone: '+521234567890', city: 'Tepic', curp: 'LOAA000101HDFLBSA4',
    financialProfile: { birthDate: '2000-01-01', rfc: 'LOAA000101AB2', addressLine1: 'Calle 1', addressLine2: '', state: 'Nayarit', postalCode: '63000' },
    stripeAgreementAcceptance: { version: 'connect-mx-2026-09-15', date: 1700000000, ip: '192.0.2.1' },
    vehicleTier: 'Go Deluxe', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const result = await serviceFor(repository).completeDriverOnboarding(
    'driver-1',
    { sub: 'driver-1', email: 'driver@example.com' },
    { email: 'driver@example.com', idempotencyKey: 'onboarding-1' },
  );
  assert.equal(result.providerId, 'driver-1');
  assert.equal(result.status, 'PENDING_APPROVAL');
  const plan = repository.transactions[0];
  const provider = plan.transactItems.find(item => item.Put?.TableName === tables.provider).Put.Item;
  assert.equal(provider.userId, 'driver-1');
  assert.equal(provider.email, 'driver@example.com');

  repository.profile = null;
  await assert.rejects(
    serviceFor(repository).completeDriverOnboarding(
      'driver-1', { sub: 'driver-1' }, { email: 'driver@example.com', idempotencyKey: 'onboarding-2' },
    ),
    error => error.code === 'DRIVER_PROFILE_REQUIRED',
  );
});

test('cannot finish onboarding from a legacy profile without financial details or recorded consent', async () => {
  const repository = new MemoryRepository();
  repository.provider = null;
  repository.profile = { driverSub: 'driver-1', userId: 'driver-1', firstName: 'Ada', lastName: 'Lovelace', phone: '+521234567890', city: 'Tepic', curp: 'LOAA000101HDFLBSA4' };
  const service = serviceFor(repository);
  const finish = () => service.completeDriverOnboarding('driver-1', { email: 'driver@example.com' }, { email: 'driver@example.com', idempotencyKey: 'legacy' });
  await assert.rejects(finish(), error => error.code === 'FINANCIAL_PROFILE_REQUIRED');
  repository.profile.financialProfile = { birthDate: '2000-01-01', rfc: 'LOAA000101AB2', addressLine1: 'Calle 1', addressLine2: '', state: 'Nayarit', postalCode: '63000' };
  await assert.rejects(finish(), error => error.code === 'STRIPE_AGREEMENT_REQUIRED');
  assert.equal(repository.transactions.length, 0);
});

test('two concurrent claims produce exactly one authoritative winner', async () => {
  const repository = new MemoryRepository(); const service = serviceFor(repository);
  const results = await Promise.allSettled([
    service.claimTrip('driver-1', 'order-1', { carId: 'car-1', idempotencyKey: 'claim-a' }),
    service.claimTrip('driver-1', 'order-1', { carId: 'car-1', idempotencyKey: 'claim-b' }),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  assert.equal(repository.order.status, 'ACCEPTED');
  assert.equal(repository.car.orderID, 'order-1');
});

test('same idempotency key replays the original claim result', async () => {
  const repository = new MemoryRepository(); const service = serviceFor(repository);
  const first = await service.claimTrip('driver-1', 'order-1', { carId: 'car-1', idempotencyKey: 'same-key' });
  const second = await service.claimTrip('driver-1', 'order-1', { carId: 'car-1', idempotencyKey: 'same-key' });
  assert.equal(first.replayed, false); assert.equal(second.replayed, true); assert.equal(repository.transactions.length, 1);
});

test('claim rejects a legacy order created before the financial cutover', async () => {
  const repository = new MemoryRepository();
  repository.order.createdAt = '2026-01-01T00:00:00.000Z';
  const service = new DriverService({
    repository, tables, financialLedgerCutoverAt: '2026-01-01T00:00:00.001Z',
    clock: () => new Date('2026-02-03T04:05:06.000Z'),
  });
  await assert.rejects(
    service.claimTrip('driver-1', 'order-1', { carId: 'car-1', idempotencyKey: 'legacy-claim' }),
    error => error.code === 'ORDER_BEFORE_FINANCIAL_CUTOVER',
  );
  assert.equal(repository.transactions.length, 0);
});

test('claim refuses an expired request even after a metadata update, with no writes', async () => {
  const repository = new MemoryRepository();
  repository.order.createdAt = '2026-02-03T02:00:00.000Z';
  repository.order.updatedAt = '2026-02-03T04:05:06.000Z';
  await assert.rejects(serviceFor(repository).claimTrip('driver-1', 'order-1', {
    carId: 'car-1', idempotencyKey: 'old-offer',
  }), error => error.code === 'ORDER_OFFER_EXPIRED');
  assert.equal(repository.transactions.length, 0);
});

test('scheduled offer is eligible only around its scheduled departure', async () => {
  const repository = new MemoryRepository();
  repository.order.createdAt = '2026-02-01T00:00:00.000Z';
  repository.order.scheduledFor = '2026-02-03T04:05:00.000Z';
  const result = await serviceFor(repository).claimTrip('driver-1', 'order-1', { carId: 'car-1', idempotencyKey: 'scheduled' });
  assert.equal(result.status, 'ACCEPTED');
});

test('cash assignment uses the strict -500 MXN debt boundary while card trips remain available', async () => {
  const allowedCash = new MemoryRepository();
  allowedCash.order.paymentProvider = 'CASH';
  allowedCash.balance = {
    providerUserId: 'driver-1', availableCents: 0, reservedPayoutCents: 0,
    cashCommissionDueCents: 49_999, updatedAt: '2026-02-03T04:00:00.000Z',
  };
  await serviceFor(allowedCash).claimTrip('driver-1', 'order-1', {
    carId: 'car-1', idempotencyKey: 'cash-below-limit',
  });
  const balanceCheck = allowedCash.transactions[0].transactItems.find(item => item.ConditionCheck?.TableName === tables.balance);
  assert.equal(balanceCheck.ConditionCheck.ExpressionAttributeValues[':cashDue'], 49_999);

  const blockedCash = new MemoryRepository();
  blockedCash.order.paymentProvider = 'CASH';
  blockedCash.balance = { providerUserId: 'driver-1', availableCents: 0, reservedPayoutCents: 0, cashCommissionDueCents: 50_000 };
  await assert.rejects(
    serviceFor(blockedCash).claimTrip('driver-1', 'order-1', { carId: 'car-1', idempotencyKey: 'cash-at-limit' }),
    error => error.code === 'CASH_TRIP_DEBT_LIMIT_REACHED',
  );

  const allowedCard = new MemoryRepository();
  allowedCard.order.paymentProvider = 'CARD';
  allowedCard.balance = { providerUserId: 'driver-1', availableCents: 0, reservedPayoutCents: 0, cashCommissionDueCents: 50_000 };
  const cardResult = await serviceFor(allowedCard).claimTrip('driver-1', 'order-1', {
    carId: 'car-1', idempotencyKey: 'card-at-limit',
  });
  assert.equal(cardResult.status, 'ACCEPTED');
});

test('SOS derives identity from the authenticated provider and validates the owned trip', async () => {
  const repository = new MemoryRepository();
  repository.provider.username = 'Backend Driver';
  repository.order = { ...repository.order, status: 'IN_PROGRESS', carId: 'car-1' };
  repository.car = { ...repository.car, orderID: 'order-1' };
  const service = serviceFor(repository);

  const input = {
    carId: 'car-1', orderId: 'order-1', latitude: 21.5, longitude: -104.9, idempotencyKey: 'sos-1',
  };
  const first = await service.createSOSAlert('driver-1', input);
  const replay = await service.createSOSAlert('driver-1', input);
  const plan = repository.transactions[0];
  const notification = plan.transactItems.find(item => item.Put?.TableName === tables.adminNotification).Put.Item;
  const secureAlert = plan.transactItems.find(item => item.Put?.TableName === tables.sosAlert).Put.Item;

  assert.match(first.alertId, /^sos-[a-f0-9]{40}$/);
  assert.equal(first.orderId, 'order-1');
  assert.equal(replay.replayed, true);
  assert.equal(repository.transactions.length, 1);
  assert.equal(secureAlert.driverSub, 'driver-1');
  assert.equal(secureAlert.driverName, 'Backend Driver');
  assert.equal(secureAlert.latitude, 21.5);
  assert.doesNotMatch(JSON.stringify(notification), /driver-1|Backend Driver|21\.5|-104\.9|p-1/);

  const foreignCar = new MemoryRepository();
  foreignCar.car.userId = 'other-driver';
  await assert.rejects(
    serviceFor(foreignCar).createSOSAlert('driver-1', { carId: 'car-1', idempotencyKey: 'sos-2' }),
    error => error.code === 'CAR_NOT_OWNED',
  );

  const foreignTrip = new MemoryRepository();
  foreignTrip.order.carId = 'other-car';
  await assert.rejects(
    serviceFor(foreignTrip).createSOSAlert('driver-1', { carId: 'car-1', orderId: 'order-1', idempotencyKey: 'sos-3' }),
    error => error.code === 'TRIP_NOT_OWNED',
  );
});

test('terminal transition returns released canonical car snapshot', async () => {
  const repository = new MemoryRepository();
  repository.order = { ...repository.order, status: 'IN_PROGRESS', carId: 'car-1' };
  repository.car = { ...repository.car, isActive: true, orderID: 'order-1' };
  repository.lock = { driverSub: 'driver-1', orderId: 'order-1', carId: 'car-1' };
  const result = await serviceFor(repository).transitionTrip('driver-1', 'order-1', { carId: 'car-1', toStatus: 'COMPLETED', idempotencyKey: 'complete-1' });
  assert.equal(result.car.orderID, null); assert.equal(result.car.isActive, false);
  assert.equal(repository.car.orderID, null); assert.equal(repository.lock, null);
});

test('cash completion archives pre-cutover trips without importing their legacy debt', async () => {
  const repository = new MemoryRepository();
  repository.order = {
    ...repository.order, status: 'IN_PROGRESS', carId: 'car-1', paymentProvider: 'CASH',
    amountCapturedCents: 10_000, platformFeeAmountCents: 1_200,
    providerEarningsAmountCents: 8_800, currency: 'MXN',
    createdAt: '2026-09-04T17:59:59.999Z',
  };
  repository.car = { ...repository.car, isActive: true, orderID: 'order-1' };
  repository.lock = { driverSub: 'driver-1', orderId: 'order-1', carId: 'car-1' };
  const service = new DriverService({
    repository, tables, financialLedgerCutoverAt: '2026-09-04T18:00:00.000Z',
    clock: () => new Date('2026-09-04T18:05:00.000Z'),
  });

  await service.transitionTrip('driver-1', 'order-1', {
    carId: 'car-1', toStatus: 'COMPLETED', idempotencyKey: 'legacy-cash-complete',
  });
  const plan = repository.transactions[0];
  assert.equal(plan.transactItems.some(item => item.Put?.TableName === tables.balanceMovement), false);
  assert.equal(plan.transactItems.some(item => item.Update?.TableName === tables.balance), false);
});

test('onboarding fails explicitly when Stripe is not configured', async () => {
  const repository = new MemoryRepository(); const service = serviceFor(repository);
  await assert.rejects(service.createOnboardingLink('driver-1', { returnUrl: 'https://driver.example/ok', refreshUrl: 'https://driver.example/retry', idempotencyKey: 'stripe-1' }), error => error.code === 'STRIPE_NOT_CONFIGURED' && error.statusCode === 503);
});

test('support messages are scoped to the authenticated driver channel', async () => {
  const repository = new MemoryRepository();
  const published = [];
  const service = new DriverService({
    repository,
    tables,
    clock: () => new Date('2026-02-03T04:05:06.000Z'),
      messagePublisher: {
        async publish(message, context) { published.push({ message, context }); return message; },
    },
  });
  const result = await service.sendSupportMessage('driver-1', {
    content: 'cipher', iv: 'iv', clientMessageId: 'm-1', idempotencyKey: 'support-1',
  });
  assert.equal(result.orderId, 'support-driver-1');
  assert.equal(published[0].message.senderId, 'driver-1');
  assert.equal(published[0].message.senderRole, 'DRIVER');
  assert.deepEqual(published[0].context, { bearerToken: undefined });
});

test('message history is limited to the owned trip or authenticated support channel', async () => {
  const repository = new MemoryRepository();
  repository.order = { ...repository.order, status: 'ACCEPTED', carId: 'car-1' };
  repository.messages = [
    { id: 'trip-message', orderId: 'order-1' },
    { id: 'support-message', orderId: 'support-driver-1' },
  ];
  const service = serviceFor(repository);

  assert.deepEqual((await service.listMessages('driver-1', 'order-1', { limit: 20 })).items.map(item => item.id), ['trip-message']);
  assert.deepEqual((await service.listSupportMessages('driver-1', { limit: 20 })).items.map(item => item.id), ['support-message']);

  repository.car.userId = 'other-driver';
  await assert.rejects(
    service.listMessages('driver-1', 'order-1', { limit: 20 }),
    error => error.code === 'CAR_NOT_OWNED',
  );
});

test('onboarding creates and attaches one Connect account before returning a hosted link', async () => {
  const repository = new MemoryRepository();
  repository.provider.email = 'driver@example.test';
  repository.attachStripeAccount = async (_providerId, _driverSub, accountId) => {
    repository.provider = {
      ...repository.provider,
      stripeAccountId: accountId,
      stripeAccountStatus: 'PENDING_VERIFICATION',
    };
    return repository.provider;
  };
  const calls = [];
  const stripeConnect = {
    async createAccount(input) { calls.push({ operation: 'account', input }); return { accountId: 'acct_new' }; },
    async ensureAutomaticPayouts(accountId) { calls.push({ operation: 'schedule', accountId }); },
    async createOnboardingLink(input) {
      calls.push({ operation: 'link', input });
      return { url: 'https://connect.stripe.test/link', expiresAt: '2027-01-01T00:00:00.000Z' };
    },
  };
  const service = new DriverService({
    repository, stripeConnect, tables, clock: () => new Date('2026-02-03T04:05:06.000Z'),
  });
  const result = await service.createOnboardingLink('driver-1', {
    returnUrl: 'https://driver.example/return',
    refreshUrl: 'https://driver.example/refresh',
    idempotencyKey: 'onboarding-1',
  });
  assert.equal(result.url, 'https://connect.stripe.test/link');
  assert.equal(repository.provider.stripeAccountId, 'acct_new');
  assert.equal(calls[0].input.idempotencyKey, 'connect-custom-v1:driver-1');
  assert.deepEqual(calls[1], { operation: 'schedule', accountId: 'acct_new' });
  assert.equal(calls[2].input.accountId, 'acct_new');
});

test('embedded Connect session reuses the identity-bound account and never persists its client secret', async () => {
  const repository = new MemoryRepository();
  repository.provider = {
    ...repository.provider,
    email: 'driver@example.test',
    stripeAccountId: 'acct_v2_driver',
  };
  repository.recordIdempotency = async () => { throw new Error('AccountSession secret must not be persisted'); };
  const calls = [];
  const service = new DriverService({
    repository,
    tables,
    clock: () => new Date('2026-02-03T04:05:06.000Z'),
    stripeConnect: {
      async verifyAccountBinding(input) { calls.push({ operation: 'verify', input }); return input; },
      async createAccountSession(input) {
        calls.push({ operation: 'session', input });
        return { accountId: input.accountId, clientSecret: 'ek_test_ephemeral', expiresAt: '2026-02-03T04:10:06.000Z' };
      },
    },
  });

  const result = await service.createConnectSession('driver-1', { idempotencyKey: 'connect-session-1' });
  assert.deepEqual(result, {
    accountId: 'acct_v2_driver', clientSecret: 'ek_test_ephemeral', expiresAt: '2026-02-03T04:10:06.000Z', replayed: false,
  });
  assert.deepEqual(calls, [
    { operation: 'verify', input: { accountId: 'acct_v2_driver', driverSub: 'driver-1' } },
    { operation: 'session', input: { accountId: 'acct_v2_driver' } },
  ]);
});

test('wallet refreshes the connected account from Stripe before exposing its status', async () => {
  const repository = new MemoryRepository();
  repository.provider = { ...repository.provider, stripeAccountId: 'acct_driver', stripeAccountStatus: 'PENDING_VERIFICATION' };
  repository.syncStripeAccount = async (_providerId, _driverSub, account) => {
    repository.provider = {
      ...repository.provider,
      stripeAccountStatus: account.status,
      stripeChargesEnabled: account.chargesEnabled,
      stripePayoutsEnabled: account.payoutsEnabled,
    };
    return repository.provider;
  };
  const service = new DriverService({
    repository,
    tables,
    clock: () => new Date('2026-02-03T04:05:06.000Z'),
    stripeConnect: {
      async getAccount(accountId) {
        assert.equal(accountId, 'acct_driver');
        return {
          accountId, status: 'ACTIVE', chargesEnabled: true, payoutsEnabled: true,
          detailsSubmitted: true, requirements: [], disabledReason: null, currentDeadline: null,
          bankLast4: '6789', bankName: 'Banco Sandbox',
        };
      },
      async getBalance(accountId) {
        assert.equal(accountId, 'acct_driver');
        return { availableCents: 5000, pendingCents: 3800, currency: 'MXN' };
      },
    },
  });

  const wallet = await service.getWallet('driver-1', { refreshStripe: true });
  assert.equal(wallet.account.status, 'ACTIVE');
  assert.equal(wallet.account.payoutsEnabled, true);
  assert.equal(wallet.availableCents, 5000);
  assert.equal(wallet.pendingCents, 3800);
});

test('background wallet reads stay on the canonical cache unless Stripe refresh is explicit', async () => {
  const repository = new MemoryRepository();
  repository.provider = {
    ...repository.provider,
    stripeAccountId: 'acct_driver',
    stripeAccountStatus: 'ACTIVE',
    stripeChargesEnabled: true,
    stripePayoutsEnabled: true,
  };
  const service = new DriverService({
    repository,
    tables,
    stripeConnect: {
      async getAccount() { throw new Error('must not call Stripe'); },
      async getBalance() { throw new Error('must not call Stripe'); },
    },
  });
  const wallet = await service.getWallet('driver-1');
  assert.equal(wallet.account.status, 'ACTIVE');
});

test('payout history comes from the authenticated driver connected account', async () => {
  const repository = new MemoryRepository();
  repository.provider = { ...repository.provider, stripeAccountId: 'acct_driver' };
  const calls = [];
  const service = new DriverService({
    repository,
    tables,
    stripeConnect: {
      async listPayouts(input) {
        calls.push(input);
        return { items: [{ id: 'po_1', amountCents: 8800, currency: 'MXN', status: 'PAID' }], nextToken: 'po_next' };
      },
    },
  });
  const result = await service.getPayouts('driver-1', { limit: 10, nextToken: 'po_before' });
  assert.equal(result.items[0].id, 'po_1');
  assert.deepEqual(calls, [{ accountId: 'acct_driver', limit: 10, nextToken: 'po_before' }]);
});

test('private driver profile is identity-bound and idempotent', async () => {
  const repository = new MemoryRepository();
  const service = serviceFor(repository);
  const input = {
    phone: '+521234567890', firstName: 'Ada', lastName: 'Lovelace', city: 'Tepic',
    financialProfile: { birthDate: '2000-01-01', rfc: 'LOAA000101AB2', addressLine1: 'Calle 1', addressLine2: '', state: 'Nayarit', postalCode: '63000' }, stripeTermsVersion: 'connect-mx-2026-09-15', clientIp: '192.0.2.1',
    curp: 'LOAA000101HDFLBSA4', vehicleBrand: 'Tesla', vehicleModel: 'Model 3',
    vehicleYear: '2024', vehiclePlate: 'ABC1234', vehicleTier: 'Go Deluxe',
    licenseNumberText: 'LIC12345', autoColor: 'Negro', createdAt: '2026-01-01T00:00:00.000Z',
    documents: {
      profilePhotoUri: 'protected/identity/providers/driver-1/profile.jpg',
      licensePhotoUri: 'private/identity/providers/driver-1/license.jpg',
      inePhotoUri: 'private/identity/providers/driver-1/ine.jpg',
      ineBackPhotoUri: 'private/identity/providers/driver-1/ine-back.jpg',
      circulationCardPhotoUri: 'private/identity/providers/driver-1/circulation.jpg',
    },
    idempotencyKey: 'profile-1',
  };
  const first = await service.upsertDriverProfile('driver-1', input);
  const replay = await service.upsertDriverProfile('driver-1', input);
  assert.equal(first.profile.userId, 'driver-1');
  assert.equal(replay.replayed, true);
  assert.deepEqual((await service.getDriverProfile('driver-1')).profile.documents, input.documents);
  await assert.rejects(
    service.upsertDriverProfile('other-driver', input),
    error => error.code === 'DOCUMENT_NOT_OWNED',
  );
});

test('bank linking preserves actual restricted Stripe state and existing driver identity', async () => {
  const repository = new MemoryRepository();
  repository.provider = { ...repository.provider, status: 'APPROVED', email: 'driver@example.test', stripeAccountId: 'acct_existing' };
  repository.profile = { userId: 'driver-1', financialProfile: { birthDate: '1990-01-01' }, stripeAgreementAcceptance: { date: 1700000000, ip: '192.0.2.1', version: 'connect-mx-2026-09-15' } };
  let synced;
  repository.syncStripeAccount = async (_provider, _driver, value) => { synced = value; return repository.provider; };
  const service = new DriverService({ repository, tables, stripeConnect: {
    async createAccount() { throw Error('must preserve existing account'); },
    async updateDriverVerification(input) { assert.equal(input.profile, repository.profile); assert.equal(input.acceptance, repository.profile.stripeAgreementAcceptance); },
    async attachBankAccount() { return { accountId: 'acct_existing', bankAccountId: 'ba_123', last4: '7897', status: 'LINKED' }; },
    async getAccount() { return { accountId: 'acct_existing', status: 'RESTRICTED', chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: false, requirements: ['individual.verification.document'], disabledReason: 'requirements.past_due', currentDeadline: null, bankLast4: '7897', bankName: 'Stripe Test Bank' }; },
    async getIdentityStatus() { return { status: 'NOT_REQUIRED' }; },
  } });
  const result = await service.attachBankAccount('driver-1', { clabe: '000000001234567897', idempotencyKey: 'bank-1' });
  assert.equal(result.clabeLast4, '7897');
  assert.equal(result.status, 'LINKED');
  assert.equal(synced.payoutsEnabled, false);
  assert.equal(synced.status, 'RESTRICTED');
  assert.deepEqual(synced.requirements, ['individual.verification.document']);
});

test('bank linking stops on rejected identity without attaching a bank or reporting success', async () => {
  const repository = new MemoryRepository();
  repository.provider = { ...repository.provider, status: 'APPROVED', email: 'driver@example.test', stripeAccountId: 'acct_existing' };
  repository.profile = { financialProfile: { birthDate: '1990-01-01' }, stripeAgreementAcceptance: { date: 1700000000, ip: '192.0.2.1' } };
  let attached = false;
  let synced = false;
  repository.syncStripeAccount = async () => { synced = true; };
  const rejected = Object.assign(new Error('No se aceptó el RFC'), { code: 'STRIPE_VERIFICATION_FAILED' });
  const service = new DriverService({ repository, tables, stripeConnect: {
    async updateDriverVerification() { throw rejected; },
    async attachBankAccount() { attached = true; },
  }, clock: () => new Date('2026-01-01T00:00:00Z') });
  await assert.rejects(service.attachBankAccount('driver-1', { clabe: '000000001234567897', idempotencyKey: 'rejected' }), error => error === rejected);
  assert.equal(attached, false);
  assert.equal(synced, false);
});

test('bank linking sends the saved front and back of INE only when Stripe requires identity', async () => {
  const repository = new MemoryRepository();
  repository.provider = { ...repository.provider, status: 'APPROVED', email: 'driver@example.test', stripeAccountId: 'acct_existing' };
  repository.profile = {
    userId: 'driver-1', financialProfile: { birthDate: '1990-01-01' },
    stripeAgreementAcceptance: { date: 1700000000, ip: '192.0.2.1', version: 'connect-mx-2026-09-15' },
    documents: { inePhotoUri: 'private/front', ineBackPhotoUri: 'private/back' },
  };
  repository.syncStripeAccount = async () => repository.provider;
  const reads = [];
  let submitted;
  let accountReads = 0;
  const service = new DriverService({ repository, tables,
    documents: { async readIdentityDocument(profile, side) {
      assert.equal(profile, repository.profile);
      reads.push(side);
      return Buffer.from(side);
    } },
    stripeConnect: {
      async updateDriverVerification() {},
      async attachBankAccount() { return { accountId: 'acct_existing', bankAccountId: 'ba_123', last4: '7897', status: 'LINKED' }; },
      async getAccount() { accountReads += 1; return { accountId: 'acct_existing', status: 'PENDING_VERIFICATION', payoutsEnabled: false }; },
      async getIdentityStatus() { return { status: 'REQUIRED' }; },
      async submitIdentityDocument(input) { submitted = input; return { status: 'PENDING', submitted: true }; },
    },
  });

  await service.attachBankAccount('driver-1', { clabe: '000000001234567897', idempotencyKey: 'bank-1' });

  assert.deepEqual(reads.sort(), ['back', 'front']);
  assert.equal(submitted.front.toString(), 'front');
  assert.equal(submitted.back.toString(), 'back');
  assert.equal(submitted.accountId, 'acct_existing');
  assert.equal(accountReads, 2);
});

test('saved INE is submitted after a delayed Stripe requirement without changing the bank', async () => {
  const repository = new MemoryRepository();
  repository.provider = { ...repository.provider, status: 'APPROVED', stripeAccountId: 'acct_existing', stripeExternalAccountLast4: '7897' };
  repository.profile = {
    userId: 'driver-1', stripeAgreementAcceptance: { date: 1700000000, ip: '192.0.2.1' },
    documents: { inePhotoUri: 'private/front', ineBackPhotoUri: 'private/back' },
  };
  const reads = [];
  const uploads = [];
  let due = false;
  const service = new DriverService({ repository, tables,
    documents: { async readIdentityDocument(_profile, side) { reads.push(side); return Buffer.from(side); } },
    stripeConnect: {
      async getIdentityStatus() { return { status: due ? 'REQUIRED' : 'NOT_REQUIRED', documentAttached: false }; },
      async submitIdentityDocument(input) { uploads.push(input); return { status: 'PENDING', submitted: true }; },
      async getAccount() { return { accountId: 'acct_existing', status: 'PENDING_VERIFICATION' }; },
    },
  });
  repository.syncStripeAccount = async () => repository.provider;

  assert.equal((await service.submitDriverIdentityDocument('driver-1', { saved: true, idempotencyKey: 'first' })).submitted, false);
  assert.equal(reads.length, 0);
  due = true;
  assert.equal((await service.submitDriverIdentityDocument('driver-1', { saved: true, idempotencyKey: 'second' })).submitted, true);
  assert.deepEqual(reads.sort(), ['back', 'front']);
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].front.toString(), 'front');
  assert.equal(uploads[0].back.toString(), 'back');
  assert.match(uploads[0].idempotencyKey, /^identity:driver-1:[a-f0-9]{32}$/);
});

test('saved INE is not read or re-uploaded after Stripe already has a document', async () => {
  const repository = new MemoryRepository();
  repository.provider = { ...repository.provider, status: 'APPROVED', stripeAccountId: 'acct_existing', stripeExternalAccountLast4: '7897' };
  repository.profile = {
    userId: 'driver-1', stripeAgreementAcceptance: { date: 1700000000, ip: '192.0.2.1' },
    documents: { inePhotoUri: 'private/front', ineBackPhotoUri: 'private/back' },
  };
  const service = new DriverService({ repository, tables,
    documents: { async readIdentityDocument() { throw Error('must not read an already submitted ID'); } },
    stripeConnect: {
      async getIdentityStatus() { return { status: 'REQUIRED', documentAttached: true, documentRejected: true }; },
      async submitIdentityDocument() { throw Error('must not re-upload'); },
    },
  });
  assert.equal((await service.submitDriverIdentityDocument('driver-1', { saved: true, idempotencyKey: 'repeat' })).submitted, false);
});

test('bank linking keeps a legacy four-document profile linked while Stripe requires the missing reverse', async () => {
  const repository = new MemoryRepository();
  repository.provider = { ...repository.provider, status: 'APPROVED', stripeAccountId: 'acct_existing' };
  repository.profile = {
    userId: 'driver-1', financialProfile: { birthDate: '1990-01-01' },
    stripeAgreementAcceptance: { date: 1700000000, ip: '192.0.2.1', version: 'connect-mx-2026-09-15' },
    documents: { inePhotoUri: 'private/front' },
  };
  let accountReads = 0;
  let synced;
  repository.syncStripeAccount = async (_provider, _driver, value) => { synced = value; return repository.provider; };
  const service = new DriverService({ repository, tables, stripeConnect: {
    async updateDriverVerification() {},
    async attachBankAccount() { return { accountId: 'acct_existing', bankAccountId: 'ba_123', last4: '7897', status: 'LINKED' }; },
    async getAccount() { accountReads += 1; return { accountId: 'acct_existing', status: 'RESTRICTED', payoutsEnabled: false, requirements: ['individual.verification.document'] }; },
    async getIdentityStatus() { return { status: 'REQUIRED' }; },
    async submitIdentityDocument() { throw Error('legacy profile has no reverse'); },
  } });

  const result = await service.attachBankAccount('driver-1', { clabe: '000000001234567897', idempotencyKey: 'bank-1' });

  assert.equal(result.status, 'LINKED');
  assert.equal(accountReads, 1);
  assert.equal(synced.payoutsEnabled, false);
  assert.deepEqual(synced.requirements, ['individual.verification.document']);
});


test('claims reject pickups beyond 10 km or with missing coordinates without committing', async () => {
  for (const latitude of [22, undefined, null, NaN]) {
    const repository = new MemoryRepository();
    repository.order.originLatitude = latitude;
    await assert.rejects(serviceFor(repository).claimTrip('driver-1', 'order-1', {
      carId: 'car-1', idempotencyKey: 'out-of-range',
    }), error => error.code === 'PICKUP_OUTSIDE_SEARCH_RADIUS');
    assert.equal(repository.transactions.length, 0);
  }
});
test('discovery uses the owned car location instead of a client location override', async () => {
  const result = await serviceFor(new MemoryRepository()).listOffers('driver-1', {
    carId: 'car-1', lat: 0, lng: 0, limit: 25,
  });
  assert.equal(result.query.lat, 21.5);
  assert.equal(result.query.lng, -104.9);
});

test('availability reconciles a cancelled assignment before starting a new shift', async () => {
  const repository = new MemoryRepository();
  repository.order.status = 'CANCELLED';
  repository.order.carId = 'car-1';
  repository.order.updatedAt = '2026-02-03T04:05:07.000Z';
  repository.car.orderID = 'order-1';
  repository.lock = { carId: 'car-1', orderId: 'order-1' };
  const execute = repository.executeTransaction.bind(repository);
  let reconciliations = 0;
  repository.executeTransaction = async plan => {
    if (plan.operation === 'RECONCILE_PASSENGER_CANCELLATION') {
      assert.equal(plan.result.orderId, 'order-1');
      assert.equal(plan.result.releasedCar, true);
      assert.equal(plan.result.releasedLock, true);
      repository.car.orderID = null;
      repository.lock = null;
      reconciliations += 1;
      return;
    }
    return execute(plan);
  };
  const result = await serviceFor(repository).updateAvailability('driver-1', {
    carId: 'car-1', isAvailable: true, latitude: 21.5, longitude: -104.9, idempotencyKey: 'after-cancel',
  });
  assert.equal(result.isAvailable, true);
  assert.equal(reconciliations, 1);
});
test('availability never releases an active trip or an assignment to another car', async () => {
  for (const status of ['ACCEPTED', 'CANCELLED']) {
    const repository = new MemoryRepository();
    repository.order.status = status;
    repository.order.carId = status === 'CANCELLED' ? 'another-car' : 'car-1';
    repository.car.orderID = 'order-1';
    repository.lock = { carId: 'car-1', orderId: 'order-1' };
    await assert.rejects(serviceFor(repository).updateAvailability('driver-1', {
      carId: 'car-1', isAvailable: true, idempotencyKey: 'blocked',
    }), error => error.code === 'ACTIVE_TRIP_EXISTS');
    assert.equal(repository.transactions.length, 0);
  }
});
