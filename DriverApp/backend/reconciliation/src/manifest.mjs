import {
  ACTIVE_ORDER_STATUSES,
  CANCELLABLE_PAYMENT_INTENT_STATUSES,
  canonicalJson,
  sha256,
} from './snapshot.mjs';

const ACTION_TYPES = new Set([
  'PROPOSE_CONDITIONAL_ORDER_CANCELLATION',
  'PROPOSE_CONDITIONAL_LOCK_RELEASE',
  'PROPOSE_CANCEL_UNCAPTURED_PAYMENT_INTENT',
]);

const BODY_KEYS = [
  'schemaVersion', 'mode', 'environment', 'applySupported', 'generatedAt',
  'sourceSnapshotSha256', 'sourceSnapshotArtifactSha256', 'decision',
  'canonicalOrders', 'actions', 'blockers', 'evidence', 'preflight', 'rollback',
];

const object = (value, code) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(code);
  return value;
};

const exactKeys = (value, keys, code) => {
  const target = object(value, code);
  if (canonicalJson(Object.keys(target).sort()) !== canonicalJson([...keys].sort())) throw new Error(code);
  return target;
};

const onlyKeys = (value, allowed, required, code) => {
  const target = object(value, code);
  if (Object.keys(target).some(key => !allowed.includes(key)) || required.some(key => !(key in target))) {
    throw new Error(code);
  }
  return target;
};

const string = (value, code) => {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(code);
  return value;
};

const exactCondition = (value, code, validate) => {
  const condition = exactKeys(value, ['operator', 'value'], code);
  if (condition.operator !== 'EQUALS' || !validate(condition.value)) throw new Error(code);
  return condition.value;
};

const nullableCondition = (value, code) => {
  const condition = object(value, code);
  if (condition.operator === 'EQUALS') {
    exactKeys(condition, ['operator', 'value'], code);
    if (typeof condition.value !== 'string' || !condition.value) throw new Error(code);
  } else {
    exactKeys(condition, ['operator'], code);
    if (!['ATTRIBUTE_NOT_EXISTS', 'ATTRIBUTE_NOT_EXISTS_OR_NULL'].includes(condition.operator)) throw new Error(code);
  }
};

const revisionConditions = (fields, code) => {
  for (const field of ['acquiredAt', 'createdAt', 'updatedAt']) {
    if (fields[field]) {
      exactCondition(fields[field], `${code}:${field}`, value => typeof value === 'string' && Number.isFinite(Date.parse(value)));
    }
  }
  for (const field of ['_version', 'version']) {
    if (fields[field]) {
      exactCondition(fields[field], `${code}:${field}`, value => Number.isSafeInteger(value) && value > 0);
    }
  }
};

const relatedConditions = (action, rowFields) => {
  const related = exactKeys(
    action.preconditions.relatedConditions,
    ['car', 'canonicalOrder'],
    `INVALID_RELATED_CONDITIONS:${action.id}`,
  );
  const car = onlyKeys(
    related.car?.fields,
    ['id', 'orderID', 'isActive', 'updatedAt', '_version', 'version'],
    ['id', 'orderID', 'isActive', 'updatedAt'],
    `INVALID_CAR_CONDITIONS:${action.id}`,
  );
  const canonical = onlyKeys(
    related.canonicalOrder?.fields,
    ['id', 'status', 'carId', 'updatedAt', '_version', 'version'],
    ['id', 'status', 'carId', 'updatedAt'],
    `INVALID_CANONICAL_ORDER_CONDITIONS:${action.id}`,
  );
  const carId = exactCondition(car.id, `INVALID_CAR_ID_CONDITION:${action.id}`, value => typeof value === 'string' && value.length > 0);
  const canonicalId = exactCondition(car.orderID, `INVALID_CAR_POINTER_CONDITION:${action.id}`, value => typeof value === 'string' && value.length > 0);
  exactCondition(car.isActive, `INVALID_CAR_ACTIVE_CONDITION:${action.id}`, value => typeof value === 'boolean');
  exactCondition(car.updatedAt, `INVALID_CAR_UPDATED_AT_CONDITION:${action.id}`, value => typeof value === 'string' && Number.isFinite(Date.parse(value)));
  exactCondition(canonical.id, `INVALID_CANONICAL_ID_CONDITION:${action.id}`, value => value === canonicalId);
  exactCondition(canonical.status, `INVALID_CANONICAL_STATUS_CONDITION:${action.id}`, value => ACTIVE_ORDER_STATUSES.includes(value));
  exactCondition(canonical.carId, `INVALID_CANONICAL_CAR_CONDITION:${action.id}`, value => value === carId);
  exactCondition(canonical.updatedAt, `INVALID_CANONICAL_UPDATED_AT_CONDITION:${action.id}`, value => typeof value === 'string' && Number.isFinite(Date.parse(value)));
  exactCondition(rowFields.carId, `INVALID_ROW_CAR_CONDITION:${action.id}`, value => value === carId);
  revisionConditions(car, `INVALID_CAR_REVISION:${action.id}`);
  revisionConditions(canonical, `INVALID_CANONICAL_REVISION:${action.id}`);
  return { carId, canonicalId };
};

const transactionFields = action => {
  string(action.transactionGroupId, `MISSING_TRANSACTION_GROUP:${action.id}`);
  if (action.executionRequirement !== 'DYNAMODB_TRANSACT_WRITE_WITH_CAR_AND_CANONICAL_ORDER_CONDITION_CHECKS') {
    throw new Error(`INVALID_TRANSACTION_REQUIREMENT:${action.id}`);
  }
  const preconditions = exactKeys(
    action.preconditions,
    ['fields', 'relatedConditions'],
    `INVALID_PRECONDITIONS:${action.id}`,
  );
  return object(preconditions.fields, `MISSING_ROW_CONDITIONS:${action.id}`);
};

const validateOrderAction = action => {
  exactKeys(action, [
    'id', 'type', 'target', 'preconditions', 'proposedChange', 'rollback',
    'transactionGroupId', 'executionRequirement',
  ], `INVALID_ORDER_ACTION_SCHEMA:${action.id}`);
  const target = exactKeys(action.target, ['tableRole', 'orderId'], `INVALID_ORDER_TARGET:${action.id}`);
  const orderId = string(target.orderId, `INVALID_ORDER_TARGET:${action.id}`);
  if (target.tableRole !== 'Order' || action.id !== `order-cancel-${orderId}` || action.transactionGroupId !== `reconcile-orphan-${orderId}`) {
    throw new Error(`INVALID_ORDER_ACTION_IDENTITY:${action.id}`);
  }
  const fields = onlyKeys(
    transactionFields(action),
    ['status', 'carId', 'updatedAt', 'paymentIntentId', 'paymentStatus', '_version', 'version'],
    ['status', 'carId', 'updatedAt', 'paymentIntentId', 'paymentStatus'],
    `INVALID_ORDER_CONDITIONS:${action.id}`,
  );
  exactCondition(fields.status, `INVALID_ORDER_STATUS_CONDITION:${action.id}`, value => ACTIVE_ORDER_STATUSES.includes(value));
  exactCondition(fields.updatedAt, `INVALID_ORDER_UPDATED_AT_CONDITION:${action.id}`, value => typeof value === 'string' && Number.isFinite(Date.parse(value)));
  nullableCondition(fields.paymentIntentId, `INVALID_ORDER_PAYMENT_INTENT_CONDITION:${action.id}`);
  nullableCondition(fields.paymentStatus, `INVALID_ORDER_PAYMENT_STATUS_CONDITION:${action.id}`);
  revisionConditions(fields, `INVALID_ORDER_REVISION:${action.id}`);
  const { canonicalId } = relatedConditions(action, fields);
  const change = exactKeys(
    action.proposedChange,
    ['status', 'reconciliationReason', 'canonicalOrderId'],
    `INVALID_ORDER_CHANGE:${action.id}`,
  );
  if (change.status !== 'CANCELLED' || change.reconciliationReason !== 'DUPLICATE_ACTIVE_ORDER_FOR_CAR' || change.canonicalOrderId !== canonicalId) {
    throw new Error(`INVALID_ORDER_CHANGE:${action.id}`);
  }
  const rollback = exactKeys(action.rollback, ['reversible', 'restore'], `INVALID_ORDER_ROLLBACK:${action.id}`);
  if (rollback.reversible !== true) throw new Error(`INVALID_ORDER_ROLLBACK:${action.id}`);
  const restore = exactKeys(rollback.restore, ['status', 'carId', 'version'], `INVALID_ORDER_ROLLBACK:${action.id}`);
  const expectedVersion = fields._version?.value ?? fields.version?.value ?? null;
  if (restore.status !== fields.status.value || restore.carId !== fields.carId.value || restore.version !== expectedVersion) {
    throw new Error(`ORDER_ROLLBACK_DOES_NOT_MATCH_SNAPSHOT:${action.id}`);
  }
};

const validateLockAction = action => {
  exactKeys(action, [
    'id', 'type', 'target', 'preconditions', 'proposedChange', 'rollback',
    'transactionGroupId', 'executionRequirement',
  ], `INVALID_LOCK_ACTION_SCHEMA:${action.id}`);
  const target = exactKeys(action.target, ['tableRole', 'lockRef'], `INVALID_LOCK_TARGET:${action.id}`);
  const lockRef = string(target.lockRef, `INVALID_LOCK_TARGET:${action.id}`);
  if (target.tableRole !== 'DriverLock' || !/^lock-release-[a-f0-9]{16}$/.test(action.id)) {
    throw new Error(`INVALID_LOCK_ACTION_IDENTITY:${action.id}`);
  }
  const fields = onlyKeys(
    transactionFields(action),
    ['driverSub', 'orderId', 'carId', 'state', 'acquiredAt', 'createdAt', 'updatedAt', 'version'],
    ['driverSub', 'orderId', 'carId', 'state'],
    `INVALID_LOCK_CONDITIONS:${action.id}`,
  );
  exactCondition(fields.driverSub, `INVALID_LOCK_SUB_CONDITION:${action.id}`, value => value === lockRef);
  const orderId = exactCondition(fields.orderId, `INVALID_LOCK_ORDER_CONDITION:${action.id}`, value => typeof value === 'string' && value.length > 0);
  exactCondition(fields.state, `INVALID_LOCK_STATE_CONDITION:${action.id}`, value => typeof value === 'string' && value !== 'RELEASED');
  if (!['acquiredAt', 'createdAt', 'updatedAt', 'version'].some(field => fields[field])) {
    throw new Error(`MISSING_LOCK_REVISION_CONDITION:${action.id}`);
  }
  revisionConditions(fields, `INVALID_LOCK_REVISION:${action.id}`);
  const { canonicalId } = relatedConditions(action, fields);
  if (action.transactionGroupId !== `reconcile-orphan-${orderId}`) throw new Error(`INVALID_LOCK_TRANSACTION_GROUP:${action.id}`);
  const change = exactKeys(
    action.proposedChange,
    ['state', 'releaseReason', 'canonicalOrderId'],
    `INVALID_LOCK_CHANGE:${action.id}`,
  );
  if (change.state !== 'RELEASED' || change.releaseReason !== 'ORPHANED_DUPLICATE_ORDER' || change.canonicalOrderId !== canonicalId) {
    throw new Error(`INVALID_LOCK_CHANGE:${action.id}`);
  }
  const rollback = exactKeys(action.rollback, ['reversible', 'restore'], `INVALID_LOCK_ROLLBACK:${action.id}`);
  if (rollback.reversible !== true) throw new Error(`INVALID_LOCK_ROLLBACK:${action.id}`);
  const restore = exactKeys(rollback.restore, ['state', 'orderId', 'carId'], `INVALID_LOCK_ROLLBACK:${action.id}`);
  if (restore.state !== fields.state.value || restore.orderId !== fields.orderId.value || restore.carId !== fields.carId.value) {
    throw new Error(`LOCK_ROLLBACK_DOES_NOT_MATCH_SNAPSHOT:${action.id}`);
  }
};

const validateStripeAction = action => {
  exactKeys(action, ['id', 'type', 'target', 'preconditions', 'proposedChange', 'rollback'], `INVALID_STRIPE_ACTION_SCHEMA:${action.id}`);
  const target = exactKeys(action.target, ['paymentIntentId', 'orderId'], `INVALID_STRIPE_TARGET:${action.id}`);
  const paymentIntentId = string(target.paymentIntentId, `INVALID_STRIPE_TARGET:${action.id}`);
  const orderId = string(target.orderId, `INVALID_STRIPE_TARGET:${action.id}`);
  if (action.id !== `stripe-cancel-${paymentIntentId}`) throw new Error(`INVALID_STRIPE_ACTION_IDENTITY:${action.id}`);
  const preconditions = exactKeys(action.preconditions, [
    'stripeMode', 'livemodeEquals', 'statusEquals', 'amountReceivedEquals', 'metadataOrderIdEquals',
  ], `INVALID_STRIPE_PRECONDITIONS:${action.id}`);
  if (
    preconditions.stripeMode !== 'test' ||
    preconditions.livemodeEquals !== false ||
    !CANCELLABLE_PAYMENT_INTENT_STATUSES.includes(preconditions.statusEquals) ||
    preconditions.amountReceivedEquals !== 0 ||
    preconditions.metadataOrderIdEquals !== orderId
  ) {
    throw new Error(`UNSAFE_STRIPE_PRECONDITIONS:${action.id}`);
  }
  const change = exactKeys(action.proposedChange, ['status', 'cancellationReason'], `INVALID_STRIPE_CHANGE:${action.id}`);
  if (change.status !== 'CANCELLED' || change.cancellationReason !== 'abandoned') throw new Error(`INVALID_STRIPE_CHANGE:${action.id}`);
  const rollback = exactKeys(action.rollback, ['reversible', 'note'], `INVALID_STRIPE_ROLLBACK:${action.id}`);
  if (rollback.reversible !== false || typeof rollback.note !== 'string') throw new Error(`INVALID_STRIPE_ROLLBACK:${action.id}`);
};

export function verifyProposalManifest(proposal) {
  object(proposal, 'INVALID_MANIFEST');
  const { manifestSha256, canonicalManifest, ...body } = proposal;
  exactKeys(body, BODY_KEYS, 'INVALID_MANIFEST_SCHEMA');
  if (canonicalJson(body) !== canonicalManifest) throw new Error('CANONICAL_MANIFEST_MISMATCH');
  if (sha256(body) !== manifestSha256) throw new Error('MANIFEST_DIGEST_MISMATCH');
  if (proposal.schemaVersion !== 2) throw new Error('UNSUPPORTED_MANIFEST_SCHEMA');
  if (proposal.mode !== 'PROPOSAL_ONLY' || proposal.environment !== 'sandbox' || proposal.applySupported !== false) {
    throw new Error('MANIFEST_IS_NOT_PROPOSAL_ONLY');
  }
  if (!Number.isFinite(Date.parse(proposal.generatedAt))) throw new Error('INVALID_MANIFEST_TIMESTAMP');
  for (const digest of [proposal.sourceSnapshotSha256, proposal.sourceSnapshotArtifactSha256]) {
    if (!/^[a-f0-9]{64}$/.test(digest ?? '')) throw new Error('INVALID_SOURCE_SNAPSHOT_DIGEST');
  }
  for (const field of ['canonicalOrders', 'actions', 'blockers', 'evidence', 'preflight']) {
    if (!Array.isArray(proposal[field])) throw new Error(`INVALID_MANIFEST_${field.toUpperCase()}`);
  }
  const rootRollback = exactKeys(
    proposal.rollback,
    ['localDryRun', 'futureConditionalUpdates', 'stripeCancellation'],
    'INVALID_MANIFEST_ROLLBACK',
  );
  Object.values(rootRollback).forEach(value => string(value, 'INVALID_MANIFEST_ROLLBACK'));
  const expectedDecision = proposal.blockers.length ? 'BLOCKED_PENDING_REVIEW' : 'READY_FOR_EXPLICIT_REVIEW';
  if (proposal.decision !== expectedDecision) throw new Error('INVALID_MANIFEST_DECISION');

  const canonicalRelations = new Set(proposal.canonicalOrders.map(item => {
    exactKeys(item, ['carId', 'orderId', 'rule'], 'INVALID_CANONICAL_ORDER_EVIDENCE');
    return `${item.carId}#${item.orderId}`;
  }));
  const actionIds = new Set();
  const orderActions = new Map();
  for (const action of proposal.actions) {
    const id = string(action?.id, 'INVALID_MANIFEST_ACTION_ID');
    if (actionIds.has(id)) throw new Error(`DUPLICATE_MANIFEST_ACTION_ID:${id}`);
    actionIds.add(id);
    if (!ACTION_TYPES.has(action.type)) throw new Error(`UNKNOWN_MANIFEST_ACTION:${action.type}`);
    if (action.type === 'PROPOSE_CONDITIONAL_ORDER_CANCELLATION') {
      validateOrderAction(action);
      orderActions.set(action.target.orderId, action);
    } else if (action.type === 'PROPOSE_CONDITIONAL_LOCK_RELEASE') {
      validateLockAction(action);
    } else {
      validateStripeAction(action);
    }
    if (action.preconditions?.relatedConditions) {
      const carId = action.preconditions.relatedConditions.car.fields.id.value;
      const orderId = action.preconditions.relatedConditions.canonicalOrder.fields.id.value;
      if (!canonicalRelations.has(`${carId}#${orderId}`)) throw new Error(`ACTION_CANONICAL_RELATION_UNKNOWN:${id}`);
    }
  }
  for (const action of proposal.actions) {
    if (action.type === 'PROPOSE_CONDITIONAL_LOCK_RELEASE' && !orderActions.has(action.preconditions.fields.orderId.value)) {
      throw new Error(`LOCK_WITHOUT_ORDER_CANCELLATION:${action.id}`);
    }
    if (action.type === 'PROPOSE_CANCEL_UNCAPTURED_PAYMENT_INTENT' && !orderActions.has(action.target.orderId)) {
      throw new Error(`STRIPE_WITHOUT_ORDER_CANCELLATION:${action.id}`);
    }
  }
  return proposal;
}
