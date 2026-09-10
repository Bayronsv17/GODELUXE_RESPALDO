import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyProposalManifest } from '../src/manifest.mjs';
import { verifyProposalAgainstSnapshot } from '../src/manifest-replay.mjs';
import { buildProposal } from '../src/planner.mjs';
import { canonicalJson, sha256 } from '../src/snapshot.mjs';

const signedSnapshot = () => {
  const body = {
    schemaVersion: 1,
    metadata: {
      mode: 'READ_ONLY', environment: 'sandbox', capturedAt: '2026-09-02T12:00:00.000Z',
      awsAccountId: '123456789012', awsRegion: 'us-east-1', stripeIncluded: true,
      tables: { order: 'OrderSandbox', car: 'CarSandbox', driverLock: 'DriverLockSandbox' },
      scopedCarIds: ['car-1'],
    },
    cars: [{ id: 'car-1', userId: 'driver-main', orderID: 'order-main', isActive: false, updatedAt: '2026-09-02T11:59:00.000Z' }],
    orders: [
      { id: 'order-main', status: 'ACCEPTED', carId: 'car-1', updatedAt: '2026-09-02T11:55:00.000Z' },
      { id: 'order-orphan', status: 'ACCEPTED', carId: 'car-1', paymentIntentId: 'pi-1', paymentStatus: 'AUTHORIZED', updatedAt: '2026-09-02T11:56:00.000Z' },
    ],
    driverLocks: [
      { driverSub: 'driver-main', orderId: 'order-main', carId: 'car-1', state: 'ACTIVE', acquiredAt: '2026-09-02T11:55:00.000Z' },
      { driverSub: 'driver-1', orderId: 'order-orphan', carId: 'car-1', state: 'ACTIVE', acquiredAt: '2026-09-02T11:56:00.000Z' },
    ],
    paymentIntents: [{ id: 'pi-1', livemode: false, status: 'requires_capture', amountReceived: 0, metadataOrderId: 'order-orphan' }],
  };
  return { ...body, snapshotSha256: sha256(body) };
};

const rehash = value => {
  const { manifestSha256: ignoredDigest, canonicalManifest: ignoredCanonical, ...body } = value;
  return { ...body, manifestSha256: sha256(body), canonicalManifest: canonicalJson(body) };
};

test('verifies the current proposal contract with transactional and Stripe guards', () => {
  const proposal = buildProposal(signedSnapshot(), { generatedAt: '2026-09-02T12:01:00.000Z' });
  assert.equal(verifyProposalManifest(proposal), proposal);
});

test('rejects a well-hashed legacy manifest without the current safety contract', () => {
  const current = buildProposal(signedSnapshot(), { generatedAt: '2026-09-02T12:01:00.000Z' });
  const legacy = rehash({ ...current, schemaVersion: 1 });
  assert.throws(() => verifyProposalManifest(legacy), /UNSUPPORTED_MANIFEST_SCHEMA/);
});

test('rejects a rehashed proposal missing reciprocal or Stripe preconditions', () => {
  const current = buildProposal(signedSnapshot(), { generatedAt: '2026-09-02T12:01:00.000Z' });
  const unsafeOrder = structuredClone(current);
  const orderAction = unsafeOrder.actions.find(action => action.type === 'PROPOSE_CONDITIONAL_ORDER_CANCELLATION');
  delete orderAction.preconditions.relatedConditions;
  assert.throws(() => verifyProposalManifest(rehash(unsafeOrder)), /INVALID_PRECONDITIONS/);

  const unsafeStripe = structuredClone(current);
  const stripeAction = unsafeStripe.actions.find(action => action.type === 'PROPOSE_CANCEL_UNCAPTURED_PAYMENT_INTENT');
  delete stripeAction.preconditions.livemodeEquals;
  assert.throws(() => verifyProposalManifest(rehash(unsafeStripe)), /INVALID_STRIPE_PRECONDITIONS/);
});

test('rejects rehashed unknown, widened, or cross-order actions', () => {
  const current = buildProposal(signedSnapshot(), { generatedAt: '2026-09-02T12:01:00.000Z' });

  const unknown = structuredClone(current);
  unknown.actions[0].type = 'PROPOSE_CAPTURE_PAYMENT';
  assert.throws(() => verifyProposalManifest(rehash(unknown)), /UNKNOWN_MANIFEST_ACTION/);

  const widened = structuredClone(current);
  const widenedOrder = widened.actions.find(action => action.type === 'PROPOSE_CONDITIONAL_ORDER_CANCELLATION');
  widenedOrder.preconditions.relatedConditions.car.fields.orderID = { operator: 'ANY' };
  widenedOrder.proposedChange.status = 'COMPLETED';
  assert.throws(() => verifyProposalManifest(rehash(widened)), /INVALID_CAR_POINTER_CONDITION|INVALID_ORDER_CHANGE/);

  const crossOrder = structuredClone(current);
  const stripeAction = crossOrder.actions.find(action => action.type === 'PROPOSE_CANCEL_UNCAPTURED_PAYMENT_INTENT');
  stripeAction.preconditions.statusEquals = 'succeeded';
  stripeAction.target.orderId = 'another-order';
  assert.throws(() => verifyProposalManifest(rehash(crossOrder)), /UNSAFE_STRIPE_PRECONDITIONS/);
});

test('cross-checks rollback values against the exact snapshot conditions', () => {
  const current = buildProposal(signedSnapshot(), { generatedAt: '2026-09-02T12:01:00.000Z' });
  const wrongOrderRollback = structuredClone(current);
  const orderAction = wrongOrderRollback.actions.find(action => action.type === 'PROPOSE_CONDITIONAL_ORDER_CANCELLATION');
  orderAction.rollback.restore = { status: 'COMPLETED', carId: 'another-car', version: 999 };
  assert.throws(() => verifyProposalManifest(rehash(wrongOrderRollback)), /ORDER_ROLLBACK_DOES_NOT_MATCH_SNAPSHOT/);

  const wrongLockRollback = structuredClone(current);
  const lockAction = wrongLockRollback.actions.find(action => action.type === 'PROPOSE_CONDITIONAL_LOCK_RELEASE');
  lockAction.rollback.restore.state = 'RELEASED';
  assert.throws(() => verifyProposalManifest(rehash(wrongLockRollback)), /LOCK_ROLLBACK_DOES_NOT_MATCH_SNAPSHOT/);
});

test('rebuilds from the source snapshot so a rehashed removed blocker cannot become READY', () => {
  const snapshot = signedSnapshot();
  const withoutCanonicalLock = {
    ...snapshot,
    driverLocks: snapshot.driverLocks.filter(lock => lock.orderId !== 'order-main'),
  };
  const { snapshotSha256: ignored, ...unsigned } = withoutCanonicalLock;
  const resignedSnapshot = { ...unsigned, snapshotSha256: sha256(unsigned) };
  const current = buildProposal(resignedSnapshot, { generatedAt: '2026-09-02T12:01:00.000Z' });
  const tampered = structuredClone(current);
  tampered.blockers = [];
  tampered.decision = 'READY_FOR_EXPLICIT_REVIEW';

  assert.throws(
    () => verifyProposalAgainstSnapshot(rehash(tampered), resignedSnapshot),
    /MANIFEST_NOT_DERIVED_FROM_SNAPSHOT/,
  );
});
