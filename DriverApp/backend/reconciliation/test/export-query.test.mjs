import assert from 'node:assert/strict';
import test from 'node:test';
import { buildScopedScanArgs, collectScanItems } from '../src/export-query.mjs';

const argumentValue = (args, name) => args[args.indexOf(name) + 1];

test('scopes DynamoDB scans before data leaves the service and projects only evidence fields', () => {
  const args = buildScopedScanArgs({
    role: 'order',
    carIds: ['car-1'],
    pointerOrderIds: ['order-canonical'],
  });
  const names = JSON.parse(argumentValue(args, '--expression-attribute-names'));
  const values = JSON.parse(argumentValue(args, '--expression-attribute-values'));
  const projectedFields = Object.values(names);

  assert.match(argumentValue(args, '--filter-expression'), / IN \(/);
  assert.deepEqual(
    new Set(Object.values(values).map(value => value.S)),
    new Set(['car-1', 'order-canonical', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS']),
  );
  assert.ok(projectedFields.includes('paymentStatus'));
  assert.ok(!projectedFields.includes('originAddress'));
  assert.ok(!projectedFields.includes('originLatitude'));
  assert.ok(!projectedFields.includes('userId'));
});

test('finds inconsistent locks by scoped car or any exported active order', () => {
  const args = buildScopedScanArgs({
    role: 'driverLock',
    carIds: ['car-1'],
    relatedOrderIds: ['order-orphan'],
    driverSubs: ['driver-1'],
  });
  const names = JSON.parse(argumentValue(args, '--expression-attribute-names'));
  assert.ok(Object.values(names).includes('carId'));
  assert.ok(Object.values(names).includes('orderId'));
  assert.ok(Object.values(names).includes('driverSub'));
  assert.match(argumentValue(args, '--filter-expression'), / OR /);
});

test('paginates every filtered scan page and rejects a repeated cursor', () => {
  const pages = [
    { Items: [{ id: { S: 'one' } }], LastEvaluatedKey: { id: { S: 'one' } } },
    { Items: [{ id: { S: 'two' } }] },
  ];
  const observedCursors = [];
  const items = collectScanItems(cursor => {
    observedCursors.push(cursor);
    return pages.shift();
  });
  assert.equal(items.length, 2);
  assert.deepEqual(observedCursors, [undefined, { id: { S: 'one' } }]);

  assert.throws(() => collectScanItems(() => ({
    Items: [], LastEvaluatedKey: { id: { S: 'same' } },
  })), /REPEATED_SCAN_CURSOR/);
});

test('bounds the number of scoped vehicles encoded into a scan expression', () => {
  assert.throws(() => buildScopedScanArgs({
    role: 'car',
    carIds: Array.from({ length: 26 }, (_, index) => `car-${index}`),
  }), /INVALID_SCOPED_CAR_IDS_COUNT/);
});

test('blocks an unbounded lock lookup when more than 100 active orders are in scope', () => {
  assert.throws(() => buildScopedScanArgs({
    role: 'driverLock',
    carIds: ['car-1'],
    relatedOrderIds: Array.from({ length: 101 }, (_, index) => `order-${index}`),
  }), /INVALID_RELATED_ORDER_IDS_COUNT/);
});
