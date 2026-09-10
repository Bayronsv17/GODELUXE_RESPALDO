import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildScopedScanArgs, collectScanItems } from '../src/export-query.mjs';
import { sha256 } from '../src/snapshot.mjs';

const HELP = `Usage: node scripts/export-snapshot.mjs --output <snapshot.json>

Performs only these external operations:
  aws sts get-caller-identity
  aws dynamodb scan
  HTTPS GET /v1/payment_intents/:id (optional, Stripe test mode only)

It has no apply, mutation, update, delete, capture, refund, or payout mode.`;

function fail(message) {
  throw new Error(message);
}

function parseArgs(argv) {
  if (argv.includes('--help')) return { help: true };
  if (argv.length !== 2 || argv[0] !== '--output' || !argv[1]) fail('USAGE_ERROR');
  return { output: resolve(argv[1]) };
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) fail(`MISSING_ENV:${name}`);
  return value;
}

function csv(name) {
  return required(name).split(',').map(value => value.trim()).filter(Boolean);
}

function safeIdentifier(value, name) {
  if (!/^[A-Za-z0-9_.:/+=,@-]+$/.test(value)) fail(`UNSAFE_IDENTIFIER:${name}`);
  return value;
}

function awsArgs(args) {
  const result = [...args, '--region', safeIdentifier(required('AWS_REGION'), 'AWS_REGION'), '--output', 'json', '--no-cli-pager'];
  const profile = process.env.AWS_PROFILE?.trim();
  if (profile) result.push('--profile', safeIdentifier(profile, 'AWS_PROFILE'));
  return result;
}

function awsRead(args) {
  const result = spawnSync('aws', awsArgs(args), { encoding: 'utf8', shell: false, maxBuffer: 64 * 1024 * 1024 });
  if (result.error) fail(`AWS_CLI_ERROR:${result.error.message}`);
  if (result.status !== 0) fail(`AWS_READ_FAILED:${String(result.stderr).trim().slice(0, 300)}`);
  return JSON.parse(result.stdout);
}

function fromAttribute(attribute) {
  if (!attribute || typeof attribute !== 'object') return undefined;
  if ('S' in attribute) return attribute.S;
  if ('N' in attribute) return Number(attribute.N);
  if ('BOOL' in attribute) return attribute.BOOL;
  if ('NULL' in attribute) return null;
  if ('L' in attribute) return attribute.L.map(fromAttribute);
  if ('M' in attribute) return Object.fromEntries(Object.entries(attribute.M).map(([key, value]) => [key, fromAttribute(value)]));
  if ('SS' in attribute) return [...attribute.SS];
  if ('NS' in attribute) return attribute.NS.map(Number);
  return undefined;
}

function unmarshall(item) {
  return Object.fromEntries(Object.entries(item).map(([key, value]) => [key, fromAttribute(value)]));
}

function scan(tableName, scopedArgs) {
  const rawItems = collectScanItems(cursor => {
    const args = ['dynamodb', 'scan', '--table-name', safeIdentifier(tableName, 'TABLE_NAME'), '--consistent-read'];
    args.push(...scopedArgs);
    if (cursor) args.push('--exclusive-start-key', JSON.stringify(cursor));
    return awsRead(args);
  });
  return rawItems.map(unmarshall);
}

function pick(object, keys) {
  return Object.fromEntries(keys.filter(key => object[key] !== undefined).map(key => [key, object[key]]));
}

async function getStripePaymentIntent(id) {
  const key = required('STRIPE_SECRET_KEY');
  if (!key.startsWith('sk_test_')) fail('STRIPE_KEY_MUST_BE_TEST_MODE');
  const response = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(id)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!response.ok) fail(`STRIPE_GET_FAILED:${id}:${response.status}`);
  const value = await response.json();
  if (value.livemode !== false) fail(`STRIPE_OBJECT_NOT_TEST_MODE:${id}`);
  return {
    id: value.id,
    status: value.status,
    amount: value.amount,
    amountReceived: value.amount_received,
    currency: value.currency,
    captureMethod: value.capture_method,
    metadataOrderId: value.metadata?.orderId ?? value.metadata?.order_id ?? null,
    livemode: value.livemode,
  };
}

function assertReadOnlyPreflight() {
  if (required('RECONCILIATION_MODE') !== 'READ_ONLY') fail('MODE_MUST_BE_READ_ONLY');
  if (required('RECONCILIATION_ENVIRONMENT') !== 'sandbox') fail('ENVIRONMENT_MUST_BE_SANDBOX');
  if (required('RECONCILIATION_ALLOW_EXTERNAL_READS') !== 'YES_I_UNDERSTAND_THIS_READS_SANDBOX') fail('READ_OPT_IN_REQUIRED');

  const configuredTables = [required('ORDER_TABLE_NAME'), required('CAR_TABLE_NAME'), required('DRIVER_LOCK_TABLE_NAME')];
  if (new Set(configuredTables).size !== configuredTables.length) fail('CANONICAL_TABLES_MUST_BE_DISTINCT');
  const allowlist = new Set(csv('RECONCILIATION_ALLOWED_TABLE_NAMES'));
  const configuredTableSet = new Set(configuredTables);
  if (allowlist.size !== configuredTables.length || [...allowlist].some(name => !configuredTableSet.has(name))) {
    fail('TABLE_ALLOWLIST_MUST_MATCH_CONFIGURED_TABLES_EXACTLY');
  }
  for (const tableName of configuredTables) {
    if (!allowlist.has(tableName)) fail(`TABLE_NOT_EXACTLY_ALLOWLISTED:${tableName}`);
  }
  return configuredTables;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return;
  }
  const [orderTable, carTable, lockTable] = assertReadOnlyPreflight();
  const expectedAccountId = required('RECONCILIATION_AWS_ACCOUNT_ID');
  const identity = awsRead(['sts', 'get-caller-identity']);
  if (identity.Account !== expectedAccountId) fail(`AWS_ACCOUNT_MISMATCH:${identity.Account}`);

  const scopedCarValues = csv('RECONCILIATION_CAR_IDS');
  if (new Set(scopedCarValues).size !== scopedCarValues.length) fail('DUPLICATE_SCOPED_CAR_ID');
  const scopedCarIds = new Set(scopedCarValues);
  const allCars = scan(carTable, buildScopedScanArgs({ role: 'car', carIds: scopedCarValues }));
  const cars = allCars.filter(car => scopedCarIds.has(car.id)).map(car => pick(car, ['id', 'userId', 'orderID', 'isActive', 'updatedAt', '_version']));
  const missingCars = [...scopedCarIds].filter(id => !cars.some(car => car.id === id));
  if (missingCars.length) fail(`SCOPED_CARS_NOT_FOUND:${missingCars.join(',')}`);

  const pointerOrderIds = new Set(cars.map(car => car.orderID).filter(Boolean));
  const orders = scan(orderTable, buildScopedScanArgs({
    role: 'order',
    carIds: scopedCarValues,
    pointerOrderIds: [...pointerOrderIds],
  }))
    .filter(order => scopedCarIds.has(order.carId) || pointerOrderIds.has(order.id))
    .map(order => pick(order, ['id', 'status', 'carId', 'paymentIntentId', 'paymentStatus', 'createdAt', 'updatedAt', '_version']));
  const orderIds = new Set(orders.map(order => order.id));
  const driverLocks = scan(lockTable, buildScopedScanArgs({
    role: 'driverLock',
    carIds: scopedCarValues,
    relatedOrderIds: [...orderIds],
    driverSubs: cars.map(car => car.userId),
  }))
    .filter(lock => scopedCarIds.has(lock.carId) || orderIds.has(lock.orderId) || cars.some(car => car.userId === lock.driverSub))
    .map(lock => pick(lock, ['id', 'driverSub', 'orderId', 'carId', 'state', 'acquiredAt', 'createdAt', 'updatedAt', 'version']));

  const paymentIntents = [];
  if (process.env.RECONCILIATION_INCLUDE_STRIPE === 'true') {
    for (const id of [...new Set(orders.map(order => order.paymentIntentId).filter(Boolean))].sort()) {
      paymentIntents.push(await getStripePaymentIntent(id));
    }
  }

  const snapshotWithoutDigest = {
    schemaVersion: 1,
    metadata: {
      mode: 'READ_ONLY',
      environment: 'sandbox',
      capturedAt: new Date().toISOString(),
      awsAccountId: identity.Account,
      awsRegion: required('AWS_REGION'),
      tables: { order: orderTable, car: carTable, driverLock: lockTable },
      stripeIncluded: process.env.RECONCILIATION_INCLUDE_STRIPE === 'true',
      scopedCarIds: [...scopedCarIds].sort(),
    },
    cars,
    orders,
    driverLocks,
    paymentIntents,
  };
  const snapshot = { ...snapshotWithoutDigest, snapshotSha256: sha256(snapshotWithoutDigest) };
  mkdirSync(dirname(args.output), { recursive: true });
  writeFileSync(args.output, `${JSON.stringify(snapshot, null, 2)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ mode: 'READ_ONLY', output: args.output, snapshotSha256: snapshot.snapshotSha256, counts: { cars: cars.length, orders: orders.length, driverLocks: driverLocks.length, paymentIntents: paymentIntents.length } }, null, 2));
}

main().catch(error => {
  console.error(`RECONCILIATION_EXPORT_FAILED:${error.message}`);
  process.exitCode = 1;
});
