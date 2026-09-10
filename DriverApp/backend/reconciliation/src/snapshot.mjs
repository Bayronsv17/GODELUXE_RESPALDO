import { createHash } from 'node:crypto';

export const ACTIVE_ORDER_STATUSES = Object.freeze(['ACCEPTED', 'ARRIVED', 'IN_PROGRESS']);
export const TERMINAL_ORDER_STATUSES = Object.freeze(['COMPLETED', 'CANCELLED']);
export const CANCELLABLE_PAYMENT_INTENT_STATUSES = Object.freeze([
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
  'requires_capture',
]);

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sha256(value) {
  return createHash('sha256').update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex');
}

function array(value, field) {
  if (!Array.isArray(value)) throw new Error(`INVALID_SNAPSHOT_${field.toUpperCase()}`);
  return value;
}

function uniqueIds(items, field) {
  const ids = new Set();
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || item.id.trim() === '') throw new Error(`INVALID_${field.toUpperCase()}_ID`);
    if (ids.has(item.id)) throw new Error(`DUPLICATE_${field.toUpperCase()}_ID:${item.id}`);
    ids.add(item.id);
  }
}

function nonEmptyString(value, code) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(code);
  return value;
}

function optionalString(value, code) {
  if (value !== undefined && value !== null) nonEmptyString(value, code);
}

function validTimestamp(value, code) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new Error(code);
}

function optionalVersion(value, code) {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) throw new Error(code);
}

function exactKeys(value, expected, code) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(code);
  const actual = Object.keys(value).sort();
  if (canonicalJson(actual) !== canonicalJson([...expected].sort())) throw new Error(code);
}

function onlyKeys(value, allowed, required, code) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(code);
  if (Object.keys(value).some(key => !allowed.includes(key)) || required.some(key => !(key in value))) {
    throw new Error(code);
  }
}

function stableId(value, code) {
  const id = nonEmptyString(value, code);
  if (id.length > 255 || !/^[A-Za-z0-9][A-Za-z0-9_.:#-]*$/.test(id)) throw new Error(code);
  return id;
}

export function validateSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') throw new Error('INVALID_SNAPSHOT');
  exactKeys(snapshot, ['schemaVersion', 'metadata', 'cars', 'orders', 'driverLocks', 'paymentIntents', 'snapshotSha256'], 'INVALID_SNAPSHOT_SCHEMA');
  if (snapshot.schemaVersion !== 1) throw new Error('UNSUPPORTED_SNAPSHOT_VERSION');
  exactKeys(snapshot.metadata, ['mode', 'environment', 'capturedAt', 'awsAccountId', 'awsRegion', 'tables', 'stripeIncluded', 'scopedCarIds'], 'INVALID_SNAPSHOT_METADATA_SCHEMA');
  if (snapshot.metadata?.mode !== 'READ_ONLY') throw new Error('SNAPSHOT_NOT_READ_ONLY');
  if (snapshot.metadata?.environment !== 'sandbox') throw new Error('SNAPSHOT_NOT_SANDBOX');
  if (!Number.isFinite(Date.parse(snapshot.metadata?.capturedAt))) throw new Error('INVALID_CAPTURE_TIMESTAMP');
  if (Date.parse(snapshot.metadata.capturedAt) > Date.now() + 5 * 60 * 1000) throw new Error('CAPTURE_TIMESTAMP_IN_FUTURE');
  if (!/^\d{12}$/.test(snapshot.metadata?.awsAccountId ?? '')) throw new Error('INVALID_SANDBOX_AWS_ACCOUNT_ID');
  if (!/^[a-z]{2}(?:-[a-z0-9]+)+-\d$/.test(snapshot.metadata?.awsRegion ?? '')) throw new Error('INVALID_SANDBOX_AWS_REGION');
  const tables = snapshot.metadata?.tables;
  if (!tables || typeof tables !== 'object') throw new Error('INVALID_CANONICAL_TABLES');
  exactKeys(tables, ['order', 'car', 'driverLock'], 'INVALID_CANONICAL_TABLES');
  const tableNames = ['order', 'car', 'driverLock'].map(role => nonEmptyString(tables[role], `INVALID_${role.toUpperCase()}_TABLE`));
  if (tableNames.some(name => name.length < 3 || name.length > 255 || !/^[A-Za-z0-9_.-]+$/.test(name))) {
    throw new Error('INVALID_CANONICAL_TABLE_NAME');
  }
  if (new Set(tableNames).size !== tableNames.length) throw new Error('CANONICAL_TABLES_MUST_BE_DISTINCT');
  if (typeof snapshot.metadata?.stripeIncluded !== 'boolean') throw new Error('INVALID_STRIPE_INCLUDED_FLAG');
  const scopedCarIds = array(snapshot.metadata?.scopedCarIds, 'metadata_scoped_car_ids');
  if (!scopedCarIds.length || scopedCarIds.some(id => typeof id !== 'string' || id.trim() === '')) {
    throw new Error('INVALID_SCOPED_CAR_IDS');
  }
  if (new Set(scopedCarIds).size !== scopedCarIds.length) throw new Error('DUPLICATE_SCOPED_CAR_ID');
  scopedCarIds.forEach(id => stableId(id, 'INVALID_SCOPED_CAR_ID'));
  if (typeof snapshot.snapshotSha256 !== 'string') throw new Error('SNAPSHOT_DIGEST_MISSING');
  const { snapshotSha256, ...unsignedSnapshot } = snapshot;
  if (sha256(unsignedSnapshot) !== snapshotSha256) throw new Error('SNAPSHOT_DIGEST_MISMATCH');

  const cars = array(snapshot.cars, 'cars');
  const orders = array(snapshot.orders, 'orders');
  const driverLocks = array(snapshot.driverLocks, 'driverLocks');
  const paymentIntents = array(snapshot.paymentIntents, 'paymentIntents');
  uniqueIds(cars, 'car');
  uniqueIds(orders, 'order');
  uniqueIds(paymentIntents, 'paymentIntent');

  const scopedCars = new Set(scopedCarIds);
  if (cars.some(car => !scopedCars.has(car.id)) || scopedCarIds.some(id => !cars.some(car => car.id === id))) {
    throw new Error('SNAPSHOT_CARS_DO_NOT_MATCH_SCOPE');
  }
  for (const car of cars) {
    onlyKeys(car, ['id', 'userId', 'orderID', 'isActive', 'updatedAt', '_version'], ['id', 'userId', 'isActive', 'updatedAt'], `INVALID_CAR_SCHEMA:${car.id}`);
    stableId(car.id, 'INVALID_CAR_ID');
    stableId(car.userId, `INVALID_CAR_USER_ID:${car.id}`);
    optionalString(car.orderID, `INVALID_CAR_ORDER_POINTER:${car.id}`);
    if (car.orderID != null) stableId(car.orderID, `INVALID_CAR_ORDER_POINTER:${car.id}`);
    if (typeof car.isActive !== 'boolean') throw new Error(`INVALID_CAR_ACTIVE_FLAG:${car.id}`);
    validTimestamp(car.updatedAt, `INVALID_CAR_UPDATED_AT:${car.id}`);
    optionalVersion(car._version, `INVALID_CAR_VERSION:${car.id}`);
  }
  for (const order of orders) {
    onlyKeys(order, ['id', 'status', 'carId', 'paymentIntentId', 'paymentStatus', 'createdAt', 'updatedAt', '_version'], ['id', 'status', 'carId', 'updatedAt'], `INVALID_ORDER_SCHEMA:${order.id}`);
    stableId(order.id, 'INVALID_ORDER_ID');
    if (!ACTIVE_ORDER_STATUSES.includes(order.status)) throw new Error(`INVALID_ORDER_STATUS:${order.id}`);
    stableId(order.carId, `INVALID_ORDER_CAR_ID:${order.id}`);
    optionalString(order.paymentIntentId, `INVALID_ORDER_PAYMENT_INTENT_ID:${order.id}`);
    if (order.paymentIntentId != null) stableId(order.paymentIntentId, `INVALID_ORDER_PAYMENT_INTENT_ID:${order.id}`);
    optionalString(order.paymentStatus, `INVALID_ORDER_PAYMENT_STATUS:${order.id}`);
    if (order.createdAt !== undefined && order.createdAt !== null) validTimestamp(order.createdAt, `INVALID_ORDER_CREATED_AT:${order.id}`);
    validTimestamp(order.updatedAt, `INVALID_ORDER_UPDATED_AT:${order.id}`);
    optionalVersion(order._version, `INVALID_ORDER_VERSION:${order.id}`);
  }

  const lockKeys = new Set();
  for (const lock of driverLocks) {
    onlyKeys(lock, ['id', 'driverSub', 'orderId', 'carId', 'state', 'acquiredAt', 'createdAt', 'updatedAt', 'version'], ['driverSub', 'orderId', 'carId', 'state'], 'INVALID_DRIVER_LOCK_SCHEMA');
    const driverSub = nonEmptyString(lock?.driverSub, 'INVALID_DRIVER_LOCK_SUB');
    stableId(driverSub, 'INVALID_DRIVER_LOCK_SUB');
    if (lockKeys.has(driverSub)) throw new Error(`DUPLICATE_DRIVER_LOCK_SUB:${driverSub}`);
    lockKeys.add(driverSub);
    stableId(lock.orderId, `INVALID_DRIVER_LOCK_ORDER_ID:${driverSub}`);
    stableId(lock.carId, `INVALID_DRIVER_LOCK_CAR_ID:${driverSub}`);
    nonEmptyString(lock.state, `INVALID_DRIVER_LOCK_STATE:${driverSub}`);
    for (const field of ['acquiredAt', 'createdAt', 'updatedAt']) {
      if (lock[field] !== undefined && lock[field] !== null) validTimestamp(lock[field], `INVALID_DRIVER_LOCK_${field.toUpperCase()}:${driverSub}`);
    }
    optionalVersion(lock.version, `INVALID_DRIVER_LOCK_VERSION:${driverSub}`);
  }

  if (paymentIntents.length && snapshot.metadata.stripeIncluded !== true) {
    throw new Error('STRIPE_EVIDENCE_WITHOUT_OPT_IN');
  }
  for (const paymentIntent of paymentIntents) {
    onlyKeys(paymentIntent, ['id', 'status', 'amount', 'amountReceived', 'currency', 'captureMethod', 'metadataOrderId', 'livemode'], ['id', 'status', 'amountReceived', 'metadataOrderId', 'livemode'], `INVALID_PAYMENT_INTENT_SCHEMA:${paymentIntent.id}`);
    stableId(paymentIntent.id, 'INVALID_PAYMENT_INTENT_ID');
    if (paymentIntent.livemode !== false) throw new Error(`PAYMENT_INTENT_NOT_TEST_MODE:${paymentIntent.id}`);
    nonEmptyString(paymentIntent.status, `INVALID_PAYMENT_INTENT_STATUS:${paymentIntent.id}`);
    optionalString(paymentIntent.metadataOrderId, `INVALID_PAYMENT_INTENT_METADATA_ORDER_ID:${paymentIntent.id}`);
    if (paymentIntent.metadataOrderId != null) stableId(paymentIntent.metadataOrderId, `INVALID_PAYMENT_INTENT_METADATA_ORDER_ID:${paymentIntent.id}`);
    if (!Number.isSafeInteger(paymentIntent.amountReceived) || paymentIntent.amountReceived < 0) {
      throw new Error(`INVALID_PAYMENT_INTENT_AMOUNT_RECEIVED:${paymentIntent.id}`);
    }
    if (paymentIntent.amount !== undefined && (!Number.isSafeInteger(paymentIntent.amount) || paymentIntent.amount < 0)) {
      throw new Error(`INVALID_PAYMENT_INTENT_AMOUNT:${paymentIntent.id}`);
    }
    if (paymentIntent.currency !== undefined && !/^[a-zA-Z]{3}$/.test(paymentIntent.currency)) {
      throw new Error(`INVALID_PAYMENT_INTENT_CURRENCY:${paymentIntent.id}`);
    }
    optionalString(paymentIntent.captureMethod, `INVALID_PAYMENT_INTENT_CAPTURE_METHOD:${paymentIntent.id}`);
  }
  if (snapshot.metadata.stripeIncluded) {
    const referenced = new Set(orders.map(order => order.paymentIntentId).filter(Boolean));
    const exported = new Set(paymentIntents.map(item => item.id));
    if ([...referenced].some(id => !exported.has(id)) || [...exported].some(id => !referenced.has(id))) {
      throw new Error('PAYMENT_INTENT_EVIDENCE_SCOPE_MISMATCH');
    }
  }

  return { cars, orders, driverLocks, paymentIntents };
}
