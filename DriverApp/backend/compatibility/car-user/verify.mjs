// Offline verifier; uses graphql already installed in DriverApp/node_modules.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import graphql from 'graphql';
import executionValues from 'graphql/execution/values.js';
const { buildASTSchema, parse, validate, print } = graphql;
const { getVariableValues } = executionValues;
import { publishTripProjection } from '../../src/adapters/appsync-publisher.js';
import { buildDriverCarProvisionPlan } from '../../src/transaction-plans.js';

const read = name => readFile(new URL(name, import.meta.url), 'utf8');
const beforeText = await read('./schema.before.graphql');
const afterText = await read('./schema.after.graphql');
const scalars = ['AWSDate', 'AWSTime', 'AWSDateTime', 'AWSTimestamp', 'AWSEmail', 'AWSJSON', 'AWSURL', 'AWSPhone', 'AWSIPAddress']
  .map(name => `scalar ${name}`).join('\n');
const before = buildASTSchema(parse(`${scalars}\n${beforeText}`), { assumeValidSDL: true });
const after = buildASTSchema(parse(`${scalars}\n${afterText}`), { assumeValidSDL: true });
const unchanged = parse(afterText);
unchanged.definitions = unchanged.definitions.filter(definition => definition.name?.value !== 'CarUserDisplay');
const car = unchanged.definitions.find(definition => definition.name?.value === 'Car');
car.fields = car.fields.filter(field => field.name.value !== 'user');
assert.equal(print(unchanged), print(parse(beforeText)), 'Only Car.user and CarUserDisplay may change');

const passenger = await read('../../../../.main-security/src/services/amplifyDataService.ts');
const constant = name => {
  const match = passenger.match(new RegExp('const ' + name + ' = `([\\s\\S]*?)`;'));
  assert.ok(match, `Missing passenger selection ${name}`);
  return match[1];
};
const carQuery = parse(`query VerifyCar($id: ID!) { getCar(id: $id) { ${constant('CAR_FIELDS')} } }`);
assert.ok(validate(before, carQuery).some(error => /user/.test(error.message)));
assert.deepEqual(validate(after, carQuery), []);

let request;
const originalFetch = global.fetch;
try {
  global.fetch = async (_url, options) => {
    request = JSON.parse(options.body);
    return { ok: true, async json() { return { data: { updateOrder: { id: 'order', status: 'ACCEPTED', carId: 'car' } } }; } };
  };
  await publishTripProjection({ appsyncGraphqlUrl: 'https://example.invalid/graphql', appsyncApiKey: 'offline-test' },
    { orderId: 'order', status: 'ACCEPTED', carId: 'car', updatedAt: '2026-09-05T00:00:00.000Z' });
} finally { global.fetch = originalFetch; }
const operation = parse(request.query);
assert.deepEqual(validate(before, operation), []);
const definitions = operation.definitions[0].variableDefinitions;
assert.equal(getVariableValues(before, definitions, request.variables).errors, undefined);
const invalid = structuredClone(request.variables);
invalid.input.updatedAt = '2026-09-05T00:00:00.000Z';
assert.ok(getVariableValues(before, definitions, invalid).errors?.length, 'Reproduce rejected updatedAt input');
const historyFields = constant('HISTORY_ORDER_FIELDS').replace('${ORDER_FIELDS}', constant('ORDER_FIELDS'));
const subscription = parse(`subscription Check { onUpdateOrder { ${historyFields} } }`);
assert.deepEqual(validate(before, subscription), []);
const selected = new Set(operation.definitions[0].selectionSet.selections[0].selectionSet.selections.map(field => field.name.value));
for (const field of subscription.definitions[0].selectionSet.selections[0].selectionSet.selections) {
  assert.ok(selected.has(field.name.value), `Missing subscription field: ${field.name.value}`);
}
assert.equal(before.getMutationType().getFields().transitionTrip, undefined);
assert.equal(before.getSubscriptionType().getFields().onTripClaimed, undefined);
assert.equal(before.getSubscriptionType().getFields().onTripTransitioned, undefined);
const resolverSource = await read('./resolver.js');
const resolverFactory = new Function('util', 'runtime', resolverSource
  .replace(/import[^;]+;/, '')
  .replaceAll('export function', 'function') + '\nreturn { request, response };');
const earlyReturn = Symbol('early-return');
const resolver = resolverFactory({
  dynamodb: { toMapValues: value => Object.fromEntries(Object.entries(value).map(([key, item]) => [key, { S: item }])) },
  error: message => { throw new Error(message); },
}, { earlyReturn: value => { assert.equal(value, null); throw earlyReturn; } });
assert.deepEqual(resolver.request({ source: { userId: 'driver' } }), {
  operation: 'GetItem', key: { id: { S: 'driver' } }, consistentRead: true,
  projection: { expression: '#username', expressionNames: { '#username': 'username' } },
});
assert.throws(() => resolver.request({ source: {} }), error => error === earlyReturn);
assert.deepEqual(resolver.response({ result: { username: 'Driver', email: 'excluded@example.invalid' } }), { username: 'Driver' });
assert.equal(resolver.response({ result: null }), null);
assert.throws(() => resolver.response({ error: { type: 'AccessDenied' } }), /Unable to read/);
console.log('CONTRACT_OK: isolated schema additions; passenger Car query; projector query and variables; rejected legacy input; subscription fields.');
console.log('RESOLVER_OK: User key, username-only projection, missing User, errors. Local JavaScript execution only; AWS runtime not tested.');
const provisioned = buildDriverCarProvisionPlan({
  tables: { car: 'Car', provider: 'Provider', idempotency: 'Idempotency', audit: 'Audit' },
  driverSub: 'driver', provider: { id: 'provider' }, vehicleTier: 'DELUXE',
  idempotencyKey: 'provision', now: '2026-09-05T00:00:00.000Z',
});
const carItem = provisioned.transactItems.find(item => item.Put?.TableName === 'Car').Put.Item;
assert.deepEqual(carItem, provisioned.result.car);
const carFields = `query { getCar(id: "driver") { ${constant('CAR_FIELDS')} } }`;
const validCar = await graphql.graphql({ schema: after, source: carFields, rootValue: { getCar: () => carItem } });
assert.equal(validCar.errors, undefined, 'New Car must satisfy the actual passenger query');
const legacyCar = { ...carItem };
delete legacyCar.createdAt;
const invalidCar = await graphql.graphql({ schema: after, source: carFields, rootValue: { getCar: () => legacyCar } });
assert.equal(invalidCar.data.getCar, null);
assert.ok(invalidCar.errors.some(error => error.path.join('.') === 'getCar.createdAt'));
console.log('CAR_PROVISION_OK: persisted Car satisfies passenger query; missing createdAt reproduces getCar:null. Existing records still need evidence-based repair.');
console.log('STILL_MISSING: transitionTrip, onTripClaimed, onTripTransitioned. AWS not contacted.');
