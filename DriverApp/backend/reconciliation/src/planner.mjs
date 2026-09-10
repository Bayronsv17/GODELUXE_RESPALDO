import {
  ACTIVE_ORDER_STATUSES,
  CANCELLABLE_PAYMENT_INTENT_STATUSES,
  canonicalJson,
  sha256,
  validateSnapshot,
} from './snapshot.mjs';

const active = status => ACTIVE_ORDER_STATUSES.includes(status);

function action(id, type, target, preconditions, proposedChange, rollback, execution = {}) {
  return { id, type, target, preconditions, proposedChange, rollback, ...execution };
}

const exact = value => value === undefined
  ? { operator: 'ATTRIBUTE_NOT_EXISTS' }
  : value === null
    ? { operator: 'ATTRIBUTE_NOT_EXISTS_OR_NULL' }
    : { operator: 'EQUALS', value };

const presentRevisionConditions = (record, fields) => Object.fromEntries(
  fields.filter(field => record[field] !== undefined).map(field => [field, exact(record[field])]),
);

function paymentDecision({ order, paymentIntent, actions, blockers, evidence }) {
  if (!order.paymentIntentId) {
    evidence.push({ kind: 'PAYMENT', orderId: order.id, decision: 'NO_PAYMENT_INTENT_REFERENCE' });
    return;
  }
  if (!paymentIntent) {
    blockers.push({ code: 'PAYMENT_INTENT_NOT_EXPORTED', orderId: order.id, paymentIntentId: order.paymentIntentId });
    return;
  }
  if (paymentIntent.livemode !== false) {
    blockers.push({
      code: 'PAYMENT_INTENT_NOT_TEST_MODE',
      orderId: order.id,
      paymentIntentId: paymentIntent.id,
    });
    return;
  }

  if (paymentIntent.metadataOrderId !== order.id) {
    blockers.push({ code: 'PAYMENT_INTENT_ORDER_MISMATCH', orderId: order.id, paymentIntentId: paymentIntent.id });
    return;
  }
  const capturedByOrder = String(order.paymentStatus ?? '').toUpperCase() === 'CAPTURED';
  const capturedByStripe = paymentIntent.status === 'succeeded' || Number(paymentIntent.amountReceived ?? 0) > 0;
  if (capturedByOrder || capturedByStripe) {
    evidence.push({ kind: 'PAYMENT', orderId: order.id, paymentIntentId: paymentIntent.id, decision: 'PRESERVE_CAPTURED' });
    return;
  }
  if (paymentIntent.status === 'canceled') {
    evidence.push({ kind: 'PAYMENT', orderId: order.id, paymentIntentId: paymentIntent.id, decision: 'ALREADY_CANCELLED' });
    return;
  }
  if (!CANCELLABLE_PAYMENT_INTENT_STATUSES.includes(paymentIntent.status)) {
    blockers.push({ code: 'PAYMENT_INTENT_STATUS_REQUIRES_REVIEW', orderId: order.id, paymentIntentId: paymentIntent.id, status: paymentIntent.status });
    return;
  }

  actions.push(action(
    `stripe-cancel-${paymentIntent.id}`,
    'PROPOSE_CANCEL_UNCAPTURED_PAYMENT_INTENT',
    { paymentIntentId: paymentIntent.id, orderId: order.id },
    {
      stripeMode: 'test',
      livemodeEquals: false,
      statusEquals: paymentIntent.status,
      amountReceivedEquals: Number(paymentIntent.amountReceived ?? 0),
      metadataOrderIdEquals: order.id,
    },
    { status: 'CANCELLED', cancellationReason: 'abandoned' },
    { reversible: false, note: 'Stripe cancellation is not reversible; a fresh PaymentIntent would be required.' },
  ));
}

export function buildProposal(snapshot, options = {}) {
  const { cars, orders, driverLocks, paymentIntents } = validateSnapshot(snapshot);
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const actions = [];
  const blockers = [];
  const evidence = [];
  const canonicalOrders = [];

  for (const car of cars) {
    const pointerId = typeof car.orderID === 'string' && car.orderID.trim() ? car.orderID : null;
    const linkedActiveOrders = orders.filter(order => order.carId === car.id && active(order.status));
    const pointerMatches = pointerId
      ? orders.filter(order => order.id === pointerId && order.carId === car.id && active(order.status))
      : [];

    if (pointerMatches.length !== 1) {
      blockers.push({
        code: pointerId ? 'CAR_ORDER_POINTER_NOT_RECIPROCAL' : 'CAR_HAS_NO_CANONICAL_ORDER_POINTER',
        carId: car.id,
        carOrderID: pointerId,
        linkedActiveOrderIds: linkedActiveOrders.map(order => order.id).sort(),
      });
      continue;
    }

    const canonical = pointerMatches[0];
    const linkedOrderIds = new Set(linkedActiveOrders.map(order => order.id));
    const scopedActiveLocks = driverLocks.filter(lock => lock.state !== 'RELEASED' && (
      lock.carId === car.id || lock.driverSub === car.userId || linkedOrderIds.has(lock.orderId)
    ));
    const canonicalLocks = scopedActiveLocks.filter(lock =>
      lock.driverSub === car.userId && lock.orderId === canonical.id && lock.carId === car.id,
    );
    if (canonicalLocks.length !== 1) {
      blockers.push({
        code: canonicalLocks.length === 0
          ? 'CANONICAL_LOCK_MIGRATION_REQUIRED'
          : 'MULTIPLE_CANONICAL_LOCKS',
        carId: car.id,
        orderId: canonical.id,
        driverSub: car.userId,
        matchingLockCount: canonicalLocks.length,
      });
    } else {
      evidence.push({
        kind: 'CANONICAL_LOCK',
        carId: car.id,
        orderId: canonical.id,
        driverSub: car.userId,
        state: canonicalLocks[0].state,
      });
    }

    const orphanIds = new Set(linkedActiveOrders.filter(order => order.id !== canonical.id).map(order => order.id));
    for (const lock of scopedActiveLocks) {
      const exactCanonical = lock.driverSub === car.userId
        && lock.orderId === canonical.id
        && lock.carId === car.id;
      const releasableOrphan = orphanIds.has(lock.orderId) && lock.carId === car.id;
      if (!exactCanonical && !releasableOrphan) {
        blockers.push({
          code: 'UNCLASSIFIED_ACTIVE_LOCK',
          lockRef: lock.driverSub,
          orderId: lock.orderId,
          carId: lock.carId,
          scopedCarId: car.id,
        });
      }
    }
    const reciprocalConditions = {
      car: {
        fields: {
          id: exact(car.id),
          orderID: exact(canonical.id),
          isActive: exact(car.isActive),
          updatedAt: exact(car.updatedAt),
          ...presentRevisionConditions(car, ['_version', 'version']),
        },
      },
      canonicalOrder: {
        fields: {
          id: exact(canonical.id),
          status: exact(canonical.status),
          carId: exact(car.id),
          updatedAt: exact(canonical.updatedAt),
          ...presentRevisionConditions(canonical, ['_version', 'version']),
        },
      },
    };
    canonicalOrders.push({ carId: car.id, orderId: canonical.id, rule: 'Car.orderID equals Order.id and Order.carId equals Car.id' });
    evidence.push({ kind: 'CANONICAL_ORDER', carId: car.id, orderId: canonical.id, status: canonical.status });

    const orphanOrders = linkedActiveOrders.filter(order => order.id !== canonical.id);
    for (const orphan of orphanOrders) {
      actions.push(action(
        `order-cancel-${orphan.id}`,
        'PROPOSE_CONDITIONAL_ORDER_CANCELLATION',
        { tableRole: 'Order', orderId: orphan.id },
        {
          fields: {
            status: exact(orphan.status),
            carId: exact(car.id),
            updatedAt: exact(orphan.updatedAt),
            paymentIntentId: exact(orphan.paymentIntentId),
            paymentStatus: exact(orphan.paymentStatus),
            ...presentRevisionConditions(orphan, ['_version', 'version']),
          },
          relatedConditions: reciprocalConditions,
        },
        { status: 'CANCELLED', reconciliationReason: 'DUPLICATE_ACTIVE_ORDER_FOR_CAR', canonicalOrderId: canonical.id },
        { reversible: true, restore: { status: orphan.status, carId: orphan.carId, version: orphan._version ?? orphan.version ?? null } },
        {
          transactionGroupId: `reconcile-orphan-${orphan.id}`,
          executionRequirement: 'DYNAMODB_TRANSACT_WRITE_WITH_CAR_AND_CANONICAL_ORDER_CONDITION_CHECKS',
        },
      ));

      const orphanLocks = driverLocks.filter(lock => lock.orderId === orphan.id && lock.carId === car.id && lock.state !== 'RELEASED');
      for (const lock of orphanLocks) {
        const lockRef = lock.driverSub;
        const revisionConditions = presentRevisionConditions(lock, ['acquiredAt', 'createdAt', 'updatedAt', 'version']);
        if (!lockRef) {
          blockers.push({ code: 'LOCK_HAS_NO_STABLE_KEY', orderId: orphan.id, carId: car.id });
          continue;
        }
        if (!Object.keys(revisionConditions).length) {
          blockers.push({ code: 'LOCK_HAS_NO_REVISION_EVIDENCE', lockRef, orderId: orphan.id, carId: car.id });
          continue;
        }
        actions.push(action(
          `lock-release-${sha256(String(lockRef)).slice(0, 16)}`,
          'PROPOSE_CONDITIONAL_LOCK_RELEASE',
          { tableRole: 'DriverLock', lockRef },
          {
            fields: {
              driverSub: exact(lock.driverSub),
              orderId: exact(orphan.id),
              carId: exact(car.id),
              state: exact(lock.state),
              ...revisionConditions,
            },
            relatedConditions: reciprocalConditions,
          },
          { state: 'RELEASED', releaseReason: 'ORPHANED_DUPLICATE_ORDER', canonicalOrderId: canonical.id },
          { reversible: true, restore: { state: lock.state ?? 'ACTIVE', orderId: lock.orderId, carId: lock.carId } },
          {
            transactionGroupId: `reconcile-orphan-${orphan.id}`,
            executionRequirement: 'DYNAMODB_TRANSACT_WRITE_WITH_CAR_AND_CANONICAL_ORDER_CONDITION_CHECKS',
          },
        ));
      }

      paymentDecision({
        order: orphan,
        paymentIntent: paymentIntents.find(item => item.id === orphan.paymentIntentId),
        actions,
        blockers,
        evidence,
      });
    }
  }

  const body = {
    schemaVersion: 2,
    mode: 'PROPOSAL_ONLY',
    environment: 'sandbox',
    applySupported: false,
    generatedAt,
    sourceSnapshotSha256: snapshot.snapshotSha256,
    sourceSnapshotArtifactSha256: sha256(snapshot),
    decision: blockers.length ? 'BLOCKED_PENDING_REVIEW' : 'READY_FOR_EXPLICIT_REVIEW',
    canonicalOrders,
    actions,
    blockers,
    evidence,
    preflight: [
      'Re-export immediately before any separately authorized apply.',
      'Verify AWS account, region, exact table names, and Stripe test mode.',
      'Require every conditional value and sourceSnapshotSha256 to remain unchanged.',
      'Require an audit record for every approved action.',
      'Never cancel a captured or partially captured PaymentIntent.',
      'Do not delete Order, Car, lock, payment, history, or audit records.',
    ],
    rollback: {
      localDryRun: 'No rollback is necessary because these scripts perform no remote writes.',
      futureConditionalUpdates: 'Use each action rollback.restore only after verifying the post-change version and audit entry.',
      stripeCancellation: 'Irreversible; excluded from automatic rollback and requires separate explicit approval.',
    },
  };

  return { ...body, manifestSha256: sha256(body), canonicalManifest: canonicalJson(body) };
}
