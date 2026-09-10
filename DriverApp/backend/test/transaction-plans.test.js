import assert from 'node:assert/strict';
import test from 'node:test';
import { buildClaimPlan, buildDeclinePlan, buildDriverCarProvisionPlan, buildDriverOnboardingPlan, buildPassengerFeedbackPlan, buildSOSAlertPlan, buildTransitionPlan } from '../src/transaction-plans.js';

const tables = Object.fromEntries(['order','car','user','provider','adminNotification','sosAlert','lock','audit','idempotency','tripHistory','eventOutbox','locationOutbox','offerDecline','balance','balanceMovement'].map(name => [name, `env-${name}`]));
const now = '2026-01-02T03:04:05.000Z';

test('card assignment cannot commit after its payment status or intent changes', () => {
  const order = { id: 'card-order', createdAt: now, paymentProvider: 'STRIPE', paymentStatus: 'AUTHORIZED', paymentIntentId: 'pi_authorized' };
  const plan = buildClaimPlan({ tables, driverSub: 'driver', provider: { id: 'provider' }, car: { id: 'car' }, order, idempotencyKey: 'card-claim', now });
  const write = plan.transactItems.find(item => item.Update?.TableName === tables.order).Update;
  assert.match(write.ConditionExpression, /#paymentStatus = :paymentStatus AND #paymentIntentId = :paymentIntentId/);
  assert.equal(write.ExpressionAttributeNames['#paymentStatus'], 'paymentStatus');
  assert.equal(write.ExpressionAttributeNames['#paymentIntentId'], 'paymentIntentId');
  assert.equal(write.ExpressionAttributeValues[':paymentStatus'], 'AUTHORIZED');
  assert.equal(write.ExpressionAttributeValues[':paymentIntentId'], 'pi_authorized');
});

test('claim plan conditionally claims Order, Car, lock, audit, history and outbox', () => {
  const plan = buildClaimPlan({ tables, driverSub: 'driver', provider: { id: 'provider' }, car: { id: 'car' }, order: { id: 'order', createdAt: now }, idempotencyKey: 'key', now });
  assert.equal(plan.transactItems.length, 9);
  assert.deepEqual(new Set(plan.transactItems.map(item => Object.values(item)[0].TableName)), new Set([tables.idempotency, tables.provider, tables.order, tables.car, tables.lock, tables.tripHistory, tables.audit, tables.eventOutbox, tables.locationOutbox]));
  assert.match(plan.transactItems[2].Update.ConditionExpression, /#status = :pending/);
  assert.match(plan.transactItems[3].Update.ConditionExpression, /attribute_not_exists\(#orderID\)/);
  assert.doesNotMatch(plan.transactItems[3].Update.UpdateExpression, /#isActive/);
  assert.equal(plan.transactItems[8].Put.Item.isAvailable, false);
});

test('claim and terminal release condition on the observed Car revision', () => {
  const car = { id: 'car', updatedAt: '2026-01-02T03:00:00.000Z' };
  const claim = buildClaimPlan({ tables, driverSub: 'driver', provider: { id: 'provider' }, car, order: { id: 'order', createdAt: now }, idempotencyKey: 'claim-revision', now });
  const carClaim = claim.transactItems.find(item => item.Update?.TableName === tables.car).Update;
  assert.match(carClaim.ConditionExpression, /#updatedAt = :expectedUpdatedAt/);
  assert.equal(carClaim.ExpressionAttributeValues[':expectedUpdatedAt'], car.updatedAt);

  const transition = buildTransitionPlan({
    tables,
    driverSub: 'driver',
    car: { ...car, orderID: 'order', isActive: true },
    order: { id: 'order', status: 'IN_PROGRESS', carId: 'car', createdAt: now },
    toStatus: 'COMPLETED',
    idempotencyKey: 'complete-revision',
    now,
  });
  const carRelease = transition.transactItems.find(item => item.Update?.TableName === tables.car).Update;
  assert.match(carRelease.ConditionExpression, /#updatedAt = :expectedUpdatedAt/);
  assert.equal(carRelease.ExpressionAttributeValues[':expectedUpdatedAt'], car.updatedAt);
});

test('cash completion records commission debt atomically with the trip transition', () => {
  const order = {
    id: 'cash-order', status: 'IN_PROGRESS', carId: 'car', createdAt: now,
    paymentProvider: 'CASH', amountCapturedCents: 10_000,
    platformFeeAmountCents: 2_000, providerEarningsAmountCents: 8_000,
    currency: 'MXN',
  };
  const plan = buildTransitionPlan({
    tables, driverSub: 'driver', car: { id: 'car', userId: 'driver', orderID: order.id },
    order, balanceSnapshot: null, toStatus: 'COMPLETED', idempotencyKey: 'complete-cash', now,
  });
  const orderUpdate = plan.transactItems.find(item => item.Update?.TableName === tables.order).Update;
  const movement = plan.transactItems.find(item => item.Put?.TableName === tables.balanceMovement).Put.Item;
  const balance = plan.transactItems.find(item => item.Update?.TableName === tables.balance).Update;

  assert.match(orderUpdate.ConditionExpression, /#paymentProvider = :paymentProvider/);
  assert.match(orderUpdate.ConditionExpression, /#fee = :fee/);
  assert.match(orderUpdate.ConditionExpression, /attribute_not_exists\(#paymentIntentId\)/);
  assert.deepEqual({
    id: movement.id, type: movement.type, direction: movement.direction,
    amountCents: movement.amountCents, grossAmountCents: movement.grossAmountCents,
    providerUserId: movement.providerUserId,
  }, {
    id: 'CASH#cash-order', type: 'CASH_COMMISSION', direction: 'DEBIT',
    amountCents: 2_000, grossAmountCents: 10_000, providerUserId: 'driver',
  });
  assert.equal(balance.ExpressionAttributeValues[':nextCashDue'], 2_000);
  assert.equal(balance.ExpressionAttributeValues[':nextAvailable'], 0);
  assert.equal(balance.ExpressionAttributeValues[':driverSub'], undefined);
  assert.match(balance.UpdateExpression, /#cashDue = :nextCashDue/);
});

test('cash completion rejects incomplete or incoherent financial fields', () => {
  assert.throws(() => buildTransitionPlan({
    tables, driverSub: 'driver', car: { id: 'car', userId: 'driver', orderID: 'cash-order' },
    order: {
      id: 'cash-order', status: 'IN_PROGRESS', carId: 'car', paymentProvider: 'CASH',
      amountCapturedCents: 10_000, platformFeeAmountCents: 2_000,
      providerEarningsAmountCents: 7_999, currency: 'MXN',
    },
    balanceSnapshot: null,
    toStatus: 'COMPLETED', idempotencyKey: 'bad-cash', now,
  }), error => error.code === 'FINANCIAL_AMOUNTS_INVALID');
});

test('cash completion preserves a rekeyed legacy debt with an exact CAS migration', () => {
  const plan = buildTransitionPlan({
    tables, driverSub: 'driver', car: { id: 'car', userId: 'driver', orderID: 'cash-order' },
    order: {
      id: 'cash-order', status: 'IN_PROGRESS', carId: 'car', paymentProvider: 'CASH',
      amountCapturedCents: 10_000, platformFeeAmountCents: 2_000,
      providerEarningsAmountCents: 8_000, currency: 'MXN',
    },
    balanceSnapshot: {
      providerUserId: 'driver', saldoTarjetaCents: 10_000,
      comisionEfectivoPendienteCents: 40_000, currency: 'MXN',
    },
    toStatus: 'COMPLETED', idempotencyKey: 'legacy-cash', now,
  });
  const balance = plan.transactItems.find(item => item.Update?.TableName === tables.balance).Update;
  assert.equal(balance.ExpressionAttributeValues[':expectedLegacyCashDue'], 40_000);
  assert.equal(balance.ExpressionAttributeValues[':nextCashDue'], 42_000);
  assert.equal(balance.ExpressionAttributeValues[':nextAvailable'], 10_000);
  assert.match(balance.ConditionExpression, /#legacyCashDue = :expectedLegacyCashDue/);
  assert.match(balance.ConditionExpression, /#legacyAvailable = :expectedLegacyAvailable/);
  assert.match(balance.UpdateExpression, /REMOVE .*#legacyCashDue/);
});

test('decline plan is driver-scoped and carries DynamoDB TTL', () => {
  const plan = buildDeclinePlan({ tables, driverSub: 'driver', orderId: 'order', carId: 'car', idempotencyKey: 'key', now, ttl: 2000000000 });
  const decline = plan.transactItems[1].Put.Item;
  assert.deepEqual({ driverSub: decline.driverSub, orderId: decline.orderId, ttl: decline.ttl }, { driverSub: 'driver', orderId: 'order', ttl: 2000000000 });
});

test('SOS transaction validates ownership and keeps PII out of shared AdminNotification', () => {
  const plan = buildSOSAlertPlan({
    tables,
    driverSub: 'driver',
    provider: { id: 'provider', userId: 'driver', username: 'Nombre canonico' },
    car: { id: 'car', userId: 'driver' },
    order: { id: 'order', carId: 'car' },
    input: { carId: 'car', orderId: 'order', latitude: 21.5, longitude: -104.9, idempotencyKey: 'key', driverUserId: 'spoofed' },
    now,
  });
  const notification = plan.transactItems.find(item => item.Put?.TableName === tables.adminNotification).Put.Item;
  const secureAlert = plan.transactItems.find(item => item.Put?.TableName === tables.sosAlert).Put.Item;

  assert.equal(plan.operation, 'CREATE_SOS_ALERT');
  assert.equal(plan.transactItems[2].ConditionCheck.ExpressionAttributeValues[':driverSub'], 'driver');
  assert.equal(plan.transactItems[3].ConditionCheck.ExpressionAttributeValues[':carId'], 'car');
  assert.deepEqual(Object.keys(notification).sort(), [
    '__typename', 'createdAt', 'id', 'message', 'status', 'title', 'type', 'updatedAt',
  ].sort());
  assert.doesNotMatch(JSON.stringify(notification), /driver|provider|Nombre canonico|21\.5|-104\.9|spoofed/);
  assert.deepEqual(secureAlert, {
    alertId: notification.id,
    driverSub: 'driver',
    providerId: 'provider',
    driverName: 'Nombre canonico',
    carId: 'car',
    orderId: 'order',
    latitude: 21.5,
    longitude: -104.9,
    status: 'PENDING',
    createdAt: now,
    updatedAt: now,
  });
});

test('feedback is only written under a completed, assigned order condition', () => {
  const plan = buildPassengerFeedbackPlan({ tables, driverSub: 'driver', car: { id: 'car' }, order: { id: 'order' }, input: { rating: 5, idempotencyKey: 'key' }, now });
  assert.match(plan.transactItems[1].Update.ConditionExpression, /#status = :completed/);
  assert.match(plan.transactItems[1].Update.ConditionExpression, /#carId = :carId/);
});

test('car provisioning is approved, identity-bound, and idempotent', () => {
  const plan = buildDriverCarProvisionPlan({
    tables,
    driverSub: 'driver',
    provider: { id: 'provider' },
    vehicleTier: 'Go Select',
    latitude: 21.5,
    longitude: -104.9,
    idempotencyKey: 'car-1',
    now,
  });
  const carPut = plan.transactItems.find(item => item.Put?.TableName === tables.car).Put;
  assert.equal(plan.operation, 'PROVISION_DRIVER_CAR');
  assert.deepEqual(carPut.Item, {
    id: 'driver', userId: 'driver', type: 'Go Select', isActive: false,
    latitude: 21.5, longitude: -104.9, createdAt: now, updatedAt: now,
  });
  assert.match(carPut.ConditionExpression, /attribute_not_exists/);
});

test('onboarding writes shared identity without private profile fields or client-selected IDs', () => {
  const plan = buildDriverOnboardingPlan({
    tables,
    driverSub: 'driver',
    existingProvider: null,
    profile: {
      firstName: 'Ada', lastName: 'Lovelace', vehicleTier: 'Go Deluxe',
      curp: 'SECRET', documents: { inePhotoUri: 'private/ine' }, createdAt: now,
    },
    email: 'driver@example.com',
    idempotencyKey: 'onboarding-1',
    now,
  });
  const provider = plan.transactItems.find(item => item.Put?.TableName === tables.provider).Put.Item;
  const notification = plan.transactItems.find(item => item.Put?.TableName === tables.adminNotification).Put.Item;
  assert.equal(provider.id, 'driver');
  assert.equal(provider.userId, 'driver');
  assert.equal(provider.vehicleTier, 'Go Deluxe');
  assert.doesNotMatch(JSON.stringify(provider), /SECRET|inePhotoUri|documents|curp/);
  assert.doesNotMatch(JSON.stringify(notification), /driver@example|Ada|Lovelace/);
  assert.equal(notification.userId, undefined);
  assert.equal(notification.providerId, undefined);
});
