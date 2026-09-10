import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTransitionPlan } from '../src/transaction-plans.js';
import { prepareCashCompletion } from '../src/financial/cash-completion.js';
import { DriverFinancialProjector, parseFinancialOrderRecord } from '../src/financial/order-financial.js';
import { DriverService } from '../src/service.js';

const now = '2026-09-05T02:30:00.000Z';
const tables = Object.fromEntries(['order', 'car', 'lock', 'audit', 'idempotency', 'tripHistory', 'eventOutbox', 'locationOutbox', 'balance', 'balanceMovement'].map(key => [key, `test-${key}`]));
const order = {
  id: 'trip-47', status: 'IN_PROGRESS', paymentProvider: 'CASH', currency: 'MXN',
  fareTotal: 47, amountAuthorizedCents: 4700, carId: 'car-1',
  createdAt: '2026-09-05T02:00:00.000Z', updatedAt: '2026-09-05T02:10:00.000Z',
};
const car = { id: 'car-1', userId: 'driver-1', orderID: order.id, isActive: true, updatedAt: order.updatedAt };
const planFor = (overrides = {}, options = {}) => buildTransitionPlan({
  tables, driverSub: car.userId, car, order: { ...order, ...overrides },
  balanceSnapshot: null, toStatus: 'COMPLETED', idempotencyKey: 'finish-1', now, ...options,
});

function assertBindings(plan) {
  for (const item of plan.transactItems) {
    const operation = Object.values(item)[0];
    const expression = `${operation.UpdateExpression ?? ''} ${operation.ConditionExpression ?? ''}`;
    for (const [pattern, attributes] of [
      [/#[A-Za-z0-9_]+/g, operation.ExpressionAttributeNames],
      [/:[A-Za-z0-9_]+/g, operation.ExpressionAttributeValues],
    ]) {
      assert.deepEqual(new Set(expression.match(pattern) ?? []), new Set(Object.keys(attributes ?? {})), operation.TableName);
      assert.ok(Object.values(attributes ?? {}).every(value => value !== undefined));
    }
  }
}

test('FINISH settles the reported 47 MXN cash shape atomically with release and realtime event', () => {
  const plan = planFor();
  assert.deepEqual({
    status: plan.result.order.status, paymentStatus: plan.result.order.paymentStatus,
    gross: plan.result.order.amountCapturedCents, fee: plan.result.order.platformFeeAmountCents,
    earnings: plan.result.order.providerEarningsAmountCents,
  }, { status: 'COMPLETED', paymentStatus: 'CAPTURED', gross: 4700, fee: 564, earnings: 4136 });
  assert.equal(plan.result.order.paymentCapturedAt, now);
  assert.equal(plan.result.car.orderID, null);
  const movement = plan.transactItems.find(item => item.Put?.TableName === tables.balanceMovement).Put;
  assert.equal(movement.Item.id, `CASH#${order.id}`);
  assert.equal(movement.Item.amountCents, 564);
  assert.equal(movement.Item.grossAmountCents, 4700);
  assert.match(movement.ConditionExpression, /attribute_not_exists/);
  assert.equal(plan.transactItems.find(item => item.Update?.TableName === tables.balance).Update.ExpressionAttributeValues[':nextCashDue'], 564);
  assert.equal(plan.transactItems.find(item => item.Put?.TableName === tables.eventOutbox).Put.Item.payload.status, 'COMPLETED');
  assert.ok(plan.transactItems.some(item => item.Delete?.TableName === tables.lock));
  assertBindings(plan);
});

test('cash initialization supports absent and DynamoDB NULL amounts and guards the observed payment and fare', () => {
  const plan = planFor({ amountCapturedCents: null, platformFeeAmountCents: null, providerEarningsAmountCents: null, paymentIntentId: null, paymentStatus: 'REQUIRES_PAYMENT_METHOD', paymentCapturedAt: null });
  const update = plan.transactItems.find(item => item.Update?.TableName === tables.order).Update;
  assert.match(update.ConditionExpression, /attribute_not_exists\(#captured\).*attribute_type\(#captured, :nullType\)/);
  assert.match(update.ConditionExpression, /#observed_amountAuthorizedCents = :observed_amountAuthorizedCents/);
  assert.match(update.ConditionExpression, /#observed_paymentStatus = :observed_paymentStatus/);
  assert.match(update.ConditionExpression, /#observed_updatedAt = :observed_updatedAt/);
  assert.equal(update.ExpressionAttributeValues[':observed_amountAuthorizedCents'], 4700);
  assert.equal(update.ExpressionAttributeValues[':observed_updatedAt'], order.updatedAt);
  assertBindings(plan);
});

test('a missing authorized amount uses the stored fare with a guard against a concurrent authorization', () => {
  const plan = planFor({ amountAuthorizedCents: null, fareTotal: 47.01 });
  assert.equal(plan.result.order.amountCapturedCents, 4701);
  assert.equal(plan.result.order.platformFeeAmountCents, 564);
  assert.equal(plan.result.order.providerEarningsAmountCents, 4137);
  const update = plan.transactItems.find(item => item.Update?.TableName === tables.order).Update;
  assert.match(update.ConditionExpression, /attribute_not_exists\(#observed_amountAuthorizedCents\)/);
  assert.equal(update.ExpressionAttributeValues[':observed_fareTotal'], 47.01);
  assertBindings(plan);
});

test('existing canonical amounts retain their agreed split without recalculation', () => {
  const plan = planFor({ amountCapturedCents: 4700, platformFeeAmountCents: 940, providerEarningsAmountCents: 3760, paymentStatus: 'CAPTURED', paymentCapturedAt: order.updatedAt });
  assert.equal(plan.result.order.platformFeeAmountCents, 940);
  assert.equal(plan.result.order.paymentCapturedAt, order.updatedAt);
  const update = plan.transactItems.find(item => item.Update?.TableName === tables.order).Update;
  assert.match(update.ConditionExpression, /#fee = :fee/);
  assert.doesNotMatch(update.UpdateExpression, /#fee/);
  assertBindings(plan);
});

test('incomplete, conflicting and invalid money is rejected instead of guessed', () => {
  for (const overrides of [
    { amountCapturedCents: 4700 },
    { amountCapturedCents: 4700, platformFeeAmountCents: 564, providerEarningsAmountCents: 4135 },
    { amountAuthorizedCents: 0 }, { amountAuthorizedCents: '4700' },
    { amountAuthorizedCents: 4700.5 }, { amountAuthorizedCents: 100_000_001 },
    { amountAuthorizedCents: null, fareTotal: 47.001 },
    { amountAuthorizedCents: null, fareTotal: null },
    { paymentStatus: 'REFUNDED' }, { paymentStatus: 'CAPTURED' },
    { paymentCapturedAt: order.updatedAt },
  ]) {
    assert.throws(() => planFor(overrides), error => error.code === 'FINANCIAL_AMOUNTS_INVALID' && error.statusCode === 409);
  }
  assert.throws(() => planFor({ currency: 'USD' }), error => error.code === 'FINANCIAL_CURRENCY_INVALID');
  assert.throws(() => planFor({ paymentIntentId: 'pi_other' }), error => error.code === 'FINANCIAL_CLASSIFICATION_INVALID');
});

test('cash settlement stays outside card, cancellation, arrival, start and pre-cutover transitions', () => {
  for (const [overrides, options] of [
    [{ paymentProvider: 'CARD' }, {}], [{ paymentProvider: 'STRIPE' }, {}],
    [{}, { toStatus: 'CANCELLED' }], [{ status: 'ACCEPTED' }, { toStatus: 'ARRIVED' }],
    [{ status: 'ARRIVED' }, { toStatus: 'IN_PROGRESS' }], [{}, { financiallyEligible: false }],
  ]) {
    const plan = planFor(overrides, options);
    assert.equal(plan.result.order.amountCapturedCents, undefined);
    assert.ok(!plan.transactItems.some(item => item.Put?.TableName === tables.balanceMovement));
    assertBindings(plan);
  }
});

test('cash fee rounding matches integer cents at the supported amount boundaries', () => {
  for (const [gross, fee] of [[1, 0], [4, 0], [5, 1], [100_000_000, 12_000_000]]) {
    const result = prepareCashCompletion({ ...order, amountAuthorizedCents: gross }, now);
    assert.equal(result.fields.platformFeeAmountCents, fee);
    assert.equal(result.fields.providerEarningsAmountCents, gross - fee);
  }
});

test('repeated FINISH and a later cash projection recognize the same commission', async () => {
  let committed = null;
  let writes = 0;
  const repository = {
    async getCar() { return committed?.result.car ?? car; },
    async getOrder() { return committed?.result.order ?? order; },
    async getDriverBalance() { return null; },
    async getIdempotency() { return committed && { operation: committed.operation, result: committed.result }; },
    async getFinancialMovement(id) { return committed?.transactItems.find(item => item.Put?.TableName === tables.balanceMovement && item.Put.Item.id === id)?.Put.Item ?? null; },
    async executeTransaction(plan) { writes += 1; committed = plan; },
  };
  const service = new DriverService({ repository, tables, clock: () => new Date(now) });
  const input = { carId: car.id, toStatus: 'COMPLETED', idempotencyKey: 'finish-1' };
  const first = await service.transitionTrip(car.userId, order.id, input);
  const replay = await service.transitionTrip(car.userId, order.id, input);
  assert.equal(first.replayed, false);
  assert.equal(replay.replayed, true);
  assert.equal(replay.order.amountCapturedCents, 4700);
  const projection = parseFinancialOrderRecord({ eventName: 'MODIFY', dynamodb: { NewImage: first.order } });
  assert.ok(projection);
  const result = await new DriverFinancialProjector({ repository, tables }).project(projection);
  assert.equal(result.replayed, true);
  assert.equal(writes, 1);
});

test('a lost transaction race returns a conflict without reporting a completed trip', async () => {
  let attempts = 0;
  const repository = {
    async getCar() { return car; }, async getOrder() { return order; },
    async getDriverBalance() { return null; }, async getIdempotency() { return null; },
    async executeTransaction() { attempts += 1; throw Object.assign(new Error('concurrent fare change'), { code: 'TRANSACTION_CONFLICT' }); },
  };
  const service = new DriverService({ repository, tables, clock: () => new Date(now) });
  await assert.rejects(service.transitionTrip(car.userId, order.id, { carId: car.id, toStatus: 'COMPLETED', idempotencyKey: 'finish-race' }), error => error.code === 'TRIP_CONFLICT');
  assert.equal(attempts, 1);
});
