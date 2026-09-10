import assert from 'node:assert/strict';
import test from 'node:test';
import { buildProposal } from '../src/planner.mjs';
import { sha256 } from '../src/snapshot.mjs';

function signedSnapshot(overrides = {}) {
  const body = {
    schemaVersion: 1,
    metadata: {
      mode: 'READ_ONLY',
      environment: 'sandbox',
      capturedAt: '2026-09-02T12:00:00.000Z',
      awsAccountId: '123456789012',
      awsRegion: 'us-east-1',
      tables: { order: 'OrderSandbox', car: 'CarSandbox', driverLock: 'DriverLockSandbox' },
      stripeIncluded: true,
      scopedCarIds: ['car-fixture'],
    },
    cars: [{ id: 'car-fixture', userId: 'driver-main', orderID: 'order-canonical', isActive: false, updatedAt: '2026-09-02T11:59:00.000Z' }],
    orders: [
      { id: 'order-canonical', status: 'ACCEPTED', carId: 'car-fixture', paymentIntentId: 'pi-canonical', paymentStatus: 'AUTHORIZED', updatedAt: '2026-09-02T11:55:00.000Z', _version: 2 },
      { id: 'order-orphan-a', status: 'ACCEPTED', carId: 'car-fixture', paymentIntentId: 'pi-a', paymentStatus: 'AUTHORIZED', updatedAt: '2026-09-02T11:56:00.000Z', _version: 3 },
      { id: 'order-orphan-b', status: 'ARRIVED', carId: 'car-fixture', paymentIntentId: 'pi-b', paymentStatus: 'CAPTURED', updatedAt: '2026-09-02T11:57:00.000Z', _version: 4 },
      { id: 'order-orphan-c', status: 'IN_PROGRESS', carId: 'car-fixture', paymentIntentId: 'pi-c', paymentStatus: 'AUTHORIZED', updatedAt: '2026-09-02T11:58:00.000Z', _version: 5 },
    ],
    driverLocks: [
      { id: 'lock-main', driverSub: 'driver-main', orderId: 'order-canonical', carId: 'car-fixture', state: 'ACTIVE', acquiredAt: '2026-09-02T11:55:00.000Z' },
      { id: 'lock-a', driverSub: 'driver-a', orderId: 'order-orphan-a', carId: 'car-fixture', state: 'ACTIVE', acquiredAt: '2026-09-02T11:56:00.000Z' },
      { id: 'lock-b', driverSub: 'driver-b', orderId: 'order-orphan-b', carId: 'car-fixture', state: 'ACTIVE', acquiredAt: '2026-09-02T11:57:00.000Z' },
      { id: 'lock-c', driverSub: 'driver-c', orderId: 'order-orphan-c', carId: 'car-fixture', state: 'ACTIVE', acquiredAt: '2026-09-02T11:58:00.000Z' },
    ],
    paymentIntents: [
      { id: 'pi-canonical', livemode: false, status: 'requires_capture', amountReceived: 0, metadataOrderId: 'order-canonical' },
      { id: 'pi-a', livemode: false, status: 'requires_capture', amountReceived: 0, metadataOrderId: 'order-orphan-a' },
      { id: 'pi-b', livemode: false, status: 'succeeded', amountReceived: 2100, metadataOrderId: 'order-orphan-b' },
      { id: 'pi-c', livemode: false, status: 'requires_action', amountReceived: 0, metadataOrderId: 'order-orphan-c' },
    ],
    ...overrides,
  };
  return { ...body, snapshotSha256: sha256(body) };
}

test('selects only the reciprocal pointer and proposes three conditional orphan cancellations', () => {
  const proposal = buildProposal(signedSnapshot(), { generatedAt: '2026-09-02T12:01:00.000Z' });
  assert.equal(proposal.decision, 'READY_FOR_EXPLICIT_REVIEW');
  assert.deepEqual(proposal.canonicalOrders, [{ carId: 'car-fixture', orderId: 'order-canonical', rule: 'Car.orderID equals Order.id and Order.carId equals Car.id' }]);
  assert.equal(proposal.actions.filter(item => item.type === 'PROPOSE_CONDITIONAL_ORDER_CANCELLATION').length, 3);
  assert.equal(proposal.actions.filter(item => item.type === 'PROPOSE_CONDITIONAL_LOCK_RELEASE').length, 3);
  const orderAction = proposal.actions.find(item => item.id === 'order-cancel-order-orphan-a');
  assert.deepEqual(orderAction.preconditions.fields.updatedAt, {
    operator: 'EQUALS', value: '2026-09-02T11:56:00.000Z',
  });
  assert.deepEqual(orderAction.preconditions.fields.paymentIntentId, {
    operator: 'EQUALS', value: 'pi-a',
  });
  assert.deepEqual(orderAction.preconditions.fields.paymentStatus, {
    operator: 'EQUALS', value: 'AUTHORIZED',
  });
  assert.deepEqual(orderAction.preconditions.relatedConditions.car.fields.orderID, {
    operator: 'EQUALS', value: 'order-canonical',
  });
  assert.deepEqual(orderAction.preconditions.relatedConditions.canonicalOrder.fields.status, {
    operator: 'EQUALS', value: 'ACCEPTED',
  });
  assert.equal(orderAction.transactionGroupId, 'reconcile-orphan-order-orphan-a');
  const lockAction = proposal.actions.find(item => item.target.lockRef === 'driver-a');
  assert.deepEqual(lockAction.preconditions.fields.state, { operator: 'EQUALS', value: 'ACTIVE' });
  assert.deepEqual(lockAction.preconditions.fields.acquiredAt, {
    operator: 'EQUALS', value: '2026-09-02T11:56:00.000Z',
  });
});

test('does not depend on AppSync version fields when updatedAt is available', () => {
  const base = signedSnapshot();
  const orders = base.orders.map(({ _version: ignored, ...order }) => order);
  const proposal = buildProposal(signedSnapshot({ orders }), {
    generatedAt: '2026-09-02T12:01:00.000Z',
  });
  assert.equal(proposal.decision, 'READY_FOR_EXPLICIT_REVIEW');
  const action = proposal.actions.find(item => item.id === 'order-cancel-order-orphan-a');
  assert.equal('_version' in action.preconditions.fields, false);
  assert.equal(action.preconditions.fields.updatedAt.operator, 'EQUALS');
});

test('blocks lock release when the snapshot has no incarnation or revision evidence', () => {
  const base = signedSnapshot();
  const driverLocks = base.driverLocks.map(lock => lock.id === 'lock-a'
    ? { id: lock.id, driverSub: lock.driverSub, orderId: lock.orderId, carId: lock.carId, state: lock.state }
    : lock);
  const proposal = buildProposal(signedSnapshot({ driverLocks }), {
    generatedAt: '2026-09-02T12:01:00.000Z',
  });
  assert.equal(proposal.decision, 'BLOCKED_PENDING_REVIEW');
  assert.ok(proposal.blockers.some(item => item.code === 'LOCK_HAS_NO_REVISION_EVIDENCE'));
  assert.ok(!proposal.actions.some(item => item.target.lockRef === 'driver-a'));
});

test('never proposes cancellation for a captured PaymentIntent', () => {
  const proposal = buildProposal(signedSnapshot(), { generatedAt: '2026-09-02T12:01:00.000Z' });
  const stripeTargets = proposal.actions.filter(item => item.type === 'PROPOSE_CANCEL_UNCAPTURED_PAYMENT_INTENT').map(item => item.target.paymentIntentId);
  assert.deepEqual(stripeTargets.sort(), ['pi-a', 'pi-c']);
  assert.ok(proposal.evidence.some(item => item.paymentIntentId === 'pi-b' && item.decision === 'PRESERVE_CAPTURED'));
});

test('blocks when Car.orderID is not reciprocal with Order.carId', () => {
  const snapshot = signedSnapshot({ cars: [{ id: 'car-fixture', userId: 'driver-main', orderID: 'order-from-other-car', isActive: false, updatedAt: '2026-09-02T11:59:00.000Z' }] });
  const proposal = buildProposal(snapshot, { generatedAt: '2026-09-02T12:01:00.000Z' });
  assert.equal(proposal.decision, 'BLOCKED_PENDING_REVIEW');
  assert.ok(proposal.blockers.some(item => item.code === 'CAR_ORDER_POINTER_NOT_RECIPROCAL'));
  assert.equal(proposal.actions.length, 0);
});

test('blocks until the canonical driver lock is migrated for active-trip recovery', () => {
  const base = signedSnapshot();
  const driverLocks = base.driverLocks.filter(lock => lock.orderId !== 'order-canonical');
  const proposal = buildProposal(signedSnapshot({ driverLocks }), {
    generatedAt: '2026-09-02T12:01:00.000Z',
  });
  assert.equal(proposal.decision, 'BLOCKED_PENDING_REVIEW');
  assert.ok(proposal.blockers.some(item => item.code === 'CANONICAL_LOCK_MIGRATION_REQUIRED'));
});

test('blocks any active lock that is neither canonical nor tied to an orphan order', () => {
  const base = signedSnapshot();
  const driverLocks = [...base.driverLocks, {
    driverSub: 'driver-unknown',
    orderId: 'order-unknown',
    carId: 'car-fixture',
    state: 'ACTIVE',
    acquiredAt: '2026-09-02T11:54:00.000Z',
  }];
  const proposal = buildProposal(signedSnapshot({ driverLocks }), {
    generatedAt: '2026-09-02T12:01:00.000Z',
  });
  assert.equal(proposal.decision, 'BLOCKED_PENDING_REVIEW');
  assert.ok(proposal.blockers.some(item => item.code === 'UNCLASSIFIED_ACTIVE_LOCK'));
});

test('blocks an uncaptured PaymentIntent whose metadata points to another order', () => {
  const base = signedSnapshot();
  const paymentIntents = base.paymentIntents.map(item => item.id === 'pi-a' ? { ...item, metadataOrderId: 'other-order' } : item);
  const proposal = buildProposal(signedSnapshot({ paymentIntents }), { generatedAt: '2026-09-02T12:01:00.000Z' });
  assert.ok(proposal.blockers.some(item => item.code === 'PAYMENT_INTENT_ORDER_MISMATCH'));
  assert.ok(!proposal.actions.some(item => item.target.paymentIntentId === 'pi-a'));
});

test('blocks a manually signed snapshot containing a live-mode PaymentIntent', () => {
  const base = signedSnapshot();
  const paymentIntents = base.paymentIntents.map(item => item.id === 'pi-a'
    ? { ...item, livemode: true }
    : item);
  assert.throws(
    () => buildProposal(signedSnapshot({ paymentIntents })),
    /PAYMENT_INTENT_NOT_TEST_MODE:pi-a/,
  );
});

for (const status of ['succeeded', 'canceled']) {
  test(`blocks a ${status} PaymentIntent whose metadata points to another order`, () => {
    const base = signedSnapshot();
    const paymentIntents = base.paymentIntents.map(item => item.id === 'pi-b'
      ? { ...item, status, metadataOrderId: 'another-order' }
      : item);
    const proposal = buildProposal(signedSnapshot({ paymentIntents }), {
      generatedAt: '2026-09-02T12:01:00.000Z',
    });

    assert.equal(proposal.decision, 'BLOCKED_PENDING_REVIEW');
    assert.ok(proposal.blockers.some(item => item.code === 'PAYMENT_INTENT_ORDER_MISMATCH'));
    assert.ok(!proposal.evidence.some(item => item.paymentIntentId === 'pi-b'));
  });
}

test('rejects a snapshot whose evidence digest was modified', () => {
  const snapshot = signedSnapshot();
  snapshot.orders[0].status = 'COMPLETED';
  assert.throws(() => buildProposal(snapshot), /SNAPSHOT_DIGEST_MISMATCH/);
});

test('rejects re-signed snapshots with extra fields, invalid Car types, or future evidence', () => {
  const withExtra = signedSnapshot({ unexpectedPassengerData: { phone: 'not-allowed' } });
  assert.throws(() => buildProposal(withExtra), /INVALID_SNAPSHOT_SCHEMA/);

  const invalidCar = signedSnapshot({
    cars: [{
      id: 'car-fixture', userId: 'driver-main', orderID: 'order-canonical',
      isActive: 'yes', updatedAt: '2026-09-02T11:59:00.000Z',
    }],
  });
  assert.throws(() => buildProposal(invalidCar), /INVALID_CAR_ACTIVE_FLAG/);

  const future = signedSnapshot({
    metadata: {
      ...signedSnapshot().metadata,
      capturedAt: '2999-01-01T00:00:00.000Z',
    },
  });
  assert.throws(() => buildProposal(future), /CAPTURE_TIMESTAMP_IN_FUTURE/);
});

test('all generated operations are proposal-only and contain no deletes', () => {
  const proposal = buildProposal(signedSnapshot(), { generatedAt: '2026-09-02T12:01:00.000Z' });
  assert.equal(proposal.applySupported, false);
  assert.ok(proposal.actions.every(item => !item.type.includes('DELETE')));
  assert.match(JSON.stringify(proposal), /PROPOSAL_ONLY/);
});
