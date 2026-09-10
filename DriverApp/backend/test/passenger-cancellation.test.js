import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPassengerCancellationPlan,
  cancellationFromOrder,
  parsePassengerCancellationRecord,
  PassengerCancellationReconciler,
} from '../src/reconciliation/passenger-cancellation.js';

const tables = Object.fromEntries(
  ['order', 'car', 'lock', 'tripHistory', 'audit', 'idempotency', 'locationOutbox'].map(name => [name, `test-${name}`]),
);
const cancellation = {
  orderId: 'order-1', carId: 'car-1', createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z', source: 'ORDER_STREAM', sourceEventId: 'event-1',
  reconciliationId: 'order-1#2026-01-02T00:00:00.000Z',
};

const image = ({ status, updatedAt = cancellation.updatedAt, carId = cancellation.carId }) => ({
  id: { S: cancellation.orderId },
  status: { S: status },
  carId: carId ? { S: carId } : { NULL: true },
  createdAt: { S: cancellation.createdAt },
  updatedAt: { S: updatedAt },
});

test('parses only an active to CANCELLED transition that preserves its Car reference', () => {
  const record = {
    eventID: 'event-1', eventName: 'MODIFY',
    dynamodb: { OldImage: image({ status: 'ARRIVED' }), NewImage: image({ status: 'CANCELLED' }) },
  };
  assert.deepEqual(parsePassengerCancellationRecord(record), cancellation);
  assert.equal(parsePassengerCancellationRecord({ ...record, eventName: 'INSERT' }), null);
  assert.equal(parsePassengerCancellationRecord({
    ...record,
    dynamodb: { OldImage: image({ status: 'PENDING' }), NewImage: image({ status: 'CANCELLED' }) },
  }), null);
  assert.equal(parsePassengerCancellationRecord({
    ...record,
    dynamodb: { OldImage: image({ status: 'ACCEPTED' }), NewImage: image({ status: 'CANCELLED', carId: 'other-car' }) },
  }), null);
});

test('scheduled sweep derives the same stable idempotency key as the stream event', () => {
  const derived = cancellationFromOrder({
    id: cancellation.orderId, carId: cancellation.carId, status: 'CANCELLED',
    createdAt: cancellation.createdAt, updatedAt: cancellation.updatedAt,
  });
  assert.equal(derived.reconciliationId, cancellation.reconciliationId);
  assert.equal(derived.source, 'SCHEDULED_SWEEP');
});

test('reconciliation plan conditionally releases reciprocal Car and lock and updates projections', () => {
  const plan = buildPassengerCancellationPlan({
    tables, cancellation, driverSub: 'driver-1', releaseCar: true, deleteLock: true,
    now: '2026-01-02T00:00:01.000Z',
  });
  const [marker, orderCheck, carUpdate, lockDelete, history, audit, location] = plan.transactItems;
  assert.equal(marker.Put.Item.scopeKey, `SYSTEM#${cancellation.reconciliationId}`);
  assert.match(orderCheck.ConditionCheck.ConditionExpression, /#updatedAt = :cancelledAt/);
  assert.match(carUpdate.Update.ConditionExpression, /#orderID = :orderId/);
  assert.match(lockDelete.Delete.ConditionExpression, /orderId = :orderId AND carId = :carId/);
  assert.equal(history.Update.ExpressionAttributeValues[':cancelled'], 'CANCELLED');
  assert.equal(audit.Put.Item.actorRole, 'SYSTEM');
  assert.equal(location.Put.Item.isAvailable, false);
  assert.equal(location.Put.Item.carIsActive, false);
  assert.equal(location.Put.Item.orderID, null);
  assert.deepEqual(plan.transactItems.filter(item => item.Delete).map(item => item.Delete.TableName), [tables.lock]);
});

class MemoryRepository {
  constructor({ carOrderId = 'order-1', lockOrderId = 'order-1', lockState = 'ACTIVE' } = {}) {
    this.order = { id: 'order-1', carId: 'car-1', status: 'CANCELLED', createdAt: cancellation.createdAt, updatedAt: cancellation.updatedAt };
    this.car = { id: 'car-1', userId: 'driver-1', isActive: true, orderID: carOrderId };
    this.lock = lockOrderId ? { driverSub: 'driver-1', orderId: lockOrderId, carId: lockOrderId === 'order-1' ? 'car-1' : 'car-new', state: lockState } : null;
    this.markers = new Map();
    this.plans = [];
  }
  async getOrder() { return { ...this.order }; }
  async getCar() { return { ...this.car }; }
  async getDriverLock() { return this.lock && { ...this.lock }; }
  async getIdempotency(sub, key) { return this.markers.get(`${sub}#${key}`) ?? null; }
  async executeTransaction(plan) {
    this.plans.push(plan);
    const carUpdate = plan.transactItems.find(item => item.Update?.TableName === tables.car);
    const lockDelete = plan.transactItems.find(item => item.Delete?.TableName === tables.lock);
    if (carUpdate) { this.car.orderID = null; this.car.isActive = false; }
    if (lockDelete) this.lock = null;
    const marker = plan.transactItems[0].Put.Item;
    this.markers.set(marker.scopeKey, { operation: marker.operation, result: marker.result });
  }
}

const reconcilerFor = repository => new PassengerCancellationReconciler({
  repository, tables, clock: () => new Date('2026-01-02T00:00:01.000Z'),
});

test('releases reciprocal state once and replays idempotently', async () => {
  const repository = new MemoryRepository();
  const reconciler = reconcilerFor(repository);

  const first = await reconciler.reconcile(cancellation);
  const replay = await reconciler.reconcile(cancellation);

  assert.equal(first.releasedCar, true);
  assert.equal(first.releasedLock, true);
  assert.equal(first.replayed, false);
  assert.equal(repository.car.orderID, null);
  assert.equal(repository.car.isActive, false);
  assert.equal(repository.lock, null);
  assert.equal(replay.replayed, true);
  assert.equal(repository.plans.length, 1);
});

test('an old cancellation preserves a newer online shift with no assignment', async () => {
  const repository = new MemoryRepository({ carOrderId: null, lockOrderId: null });
  repository.car.updatedAt = '2026-01-02T01:00:00.000Z';

  const result = await reconcilerFor(repository).reconcile(cancellation);

  assert.equal(result.alreadyReleased, true);
  assert.equal(repository.car.isActive, true);
  assert.equal(repository.car.updatedAt, '2026-01-02T01:00:00.000Z');
  assert.equal(repository.plans.length, 0);
});

test('a driver-originated terminal release is acknowledged without duplicate audit or outbox', async () => {
  const repository = new MemoryRepository({ carOrderId: null, lockOrderId: null });
  repository.car.isActive = false;

  const result = await reconcilerFor(repository).reconcile(cancellation);

  assert.deepEqual(result, {
    orderId: 'order-1', carId: 'car-1', status: 'CANCELLED', alreadyReleased: true, replayed: false,
  });
  assert.equal(repository.plans.length, 0);
});

test('a driver-originated RELEASED lock is preserved and acknowledged', async () => {
  const repository = new MemoryRepository({ carOrderId: null, lockOrderId: 'order-1', lockState: 'RELEASED' });
  repository.car.isActive = false;

  const result = await reconcilerFor(repository).reconcile(cancellation);

  assert.equal(result.alreadyReleased, true);
  assert.equal(repository.lock.state, 'RELEASED');
  assert.equal(repository.plans.length, 0);
});

test('a released lock does not let an old cancellation stop the next shift', async () => {
  const repository = new MemoryRepository({ carOrderId: null, lockOrderId: 'order-1', lockState: 'RELEASED' });

  const result = await reconcilerFor(repository).reconcile(cancellation);

  assert.equal(result.alreadyReleased, true);
  assert.equal(repository.car.isActive, true);
  assert.equal(repository.lock.state, 'RELEASED');
  assert.equal(repository.plans.length, 0);
});

test('partial safe state releases only the reciprocal Car when the lock is already absent', async () => {
  const repository = new MemoryRepository({ carOrderId: 'order-1', lockOrderId: null });

  const result = await reconcilerFor(repository).reconcile(cancellation);

  assert.equal(result.releasedCar, true);
  assert.equal(result.releasedLock, false);
  assert.equal(repository.car.orderID, null);
  assert.equal(repository.plans[0].transactItems.filter(item => item.Delete).length, 0);
});

test('partial safe state deletes only the reciprocal lock when Car is already released', async () => {
  const repository = new MemoryRepository({ carOrderId: null, lockOrderId: 'order-1' });

  const result = await reconcilerFor(repository).reconcile(cancellation);

  assert.equal(result.releasedCar, false);
  assert.equal(result.releasedLock, true);
  assert.equal(repository.lock, null);
  assert.equal(repository.plans[0].transactItems.filter(item => item.Delete).length, 1);
  assert.equal(repository.car.isActive, true);
  assert.equal(repository.plans[0].transactItems.some(item => item.Update?.TableName === tables.car), false);
  assert.equal(repository.plans[0].transactItems.some(item => item.Put?.TableName === tables.locationOutbox), false);
  assert.match(repository.plans[0].transactItems.find(item => item.ConditionCheck?.TableName === tables.car).ConditionCheck.ConditionExpression, /attribute_not_exists\(#orderID\)/);
});

test('a shift restarted during reconciliation survives a transaction conflict', async () => {
  const repository = new MemoryRepository();
  repository.executeTransaction = async () => {
    repository.car = { ...repository.car, orderID: null, isActive: true };
    repository.lock = null;
    throw Object.assign(new Error('conditional conflict'), { code: 'TRANSACTION_CONFLICT' });
  };
  const result = await reconcilerFor(repository).reconcile(cancellation);
  assert.equal(result.alreadyReleased, true);
  assert.equal(repository.car.isActive, true);
});

test('an old cancellation never releases a newer trip or lock', async () => {
  const repository = new MemoryRepository({ carOrderId: 'order-new', lockOrderId: 'order-new' });

  const result = await reconcilerFor(repository).reconcile(cancellation);

  assert.deepEqual(result, { stale: true, replayed: false, orderId: 'order-1' });
  assert.equal(repository.car.orderID, 'order-new');
  assert.equal(repository.lock.orderId, 'order-new');
  assert.equal(repository.plans.length, 0);
});

test('transaction conditions stop a newer trip claimed after the consistent reads', async () => {
  const repository = new MemoryRepository();
  repository.executeTransaction = async () => {
    repository.car = { ...repository.car, orderID: 'order-new' };
    repository.lock = { driverSub: 'driver-1', orderId: 'order-new', carId: 'car-1' };
    throw Object.assign(new Error('conditional conflict'), { code: 'TRANSACTION_CONFLICT' });
  };

  const result = await reconcilerFor(repository).reconcile(cancellation);

  assert.deepEqual(result, { stale: true, replayed: false, orderId: 'order-1' });
  assert.equal(repository.car.orderID, 'order-new');
  assert.equal(repository.lock.orderId, 'order-new');
});

test('a stale Order version is ignored before touching Car or lock', async () => {
  const repository = new MemoryRepository();
  repository.order.updatedAt = '2026-01-03T00:00:00.000Z';

  const result = await reconcilerFor(repository).reconcile(cancellation);

  assert.equal(result.stale, true);
  assert.equal(repository.car.orderID, 'order-1');
  assert.equal(repository.plans.length, 0);
});

test('cancellation projection timestamp advances beyond the observed Car revision', async () => {
  const repository = new MemoryRepository();
  repository.order = { id: 'order-1', status: 'CANCELLED', carId: 'car-1', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T03:04:05.000Z' };
  repository.car = { id: 'car-1', userId: 'driver-1', orderID: 'order-1', isActive: true, updatedAt: '2026-01-02T03:05:00.000Z' };
  repository.lock = { driverSub: 'driver-1', orderId: 'order-1', carId: 'car-1', state: 'ACTIVE' };
  const reconciler = new PassengerCancellationReconciler({
    repository,
    tables,
    clock: () => new Date('2026-01-02T03:04:05.000Z'),
  });
  await reconciler.reconcile({
    orderId: 'order-1', carId: 'car-1',
    createdAt: repository.order.createdAt,
    updatedAt: repository.order.updatedAt,
    source: 'ORDER_STREAM', sourceEventId: 'event-1',
    reconciliationId: 'order-1#2026-01-02T03:04:05.000Z',
  });
  assert.equal(repository.plans[0].transactItems.find(item => item.Put?.TableName === tables.locationOutbox).Put.Item.occurredAt, '2026-01-02T03:05:00.001Z');
});
