import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createAppSyncMessagePublisher, publishCarProjection, publishTripProjection } from '../src/adapters/appsync-publisher.js';
import { buildClaimPlan } from '../src/transaction-plans.js';

const config = {
  appsyncGraphqlUrl: 'https://example.appsync-api.us-east-1.amazonaws.com/graphql',
  appsyncApiKey: 'backend-test-key',
  region: 'us-east-1',
};
const driverBearer = 'eyJhbGciOiJub25lIn0.driver.payload';

test('message creation matches the passenger CreateMessageInput and uses the server timestamp', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  const schema = readFileSync(new URL('../compatibility/car-user/schema.after.graphql', import.meta.url), 'utf8');
  const inputDefinition = schema.match(/input CreateMessageInput\s*\{([^}]+)\}/)[1];
  const allowedFields = [...inputDefinition.matchAll(/(\w+)\s*:/g)].map(match => match[1]);
  const message = { id: 'm-1', orderId: 'o-1', senderId: 'd-1', senderRole: 'DRIVER', content: 'cipher', iv: 'iv', createdAt: '2026-01-01T00:00:00.000Z' };
  const serverTimestamp = '2026-01-01T00:00:01.000Z';
  global.fetch = async (_url, options) => {
    assert.equal(options.headers.Authorization, driverBearer);
    const { query, variables } = JSON.parse(options.body);
    if (query.includes('DriverGetMessage')) return { ok: true, async json() { return { data: { getMessage: null } }; } };
    const invalidFields = Object.keys(variables.input).filter(field => !allowedFields.includes(field));
    if (invalidFields.length) return { ok: true, async json() { return { errors: [{ message: `Invalid CreateMessageInput fields: ${invalidFields.join(',')}` }] }; } };
    assert.deepEqual(Object.keys(variables.input).sort(), allowedFields.sort());
    return { ok: true, async json() { return { data: { createMessage: { ...variables.input, createdAt: serverTimestamp } } }; } };
  };
  const result = await createAppSyncMessagePublisher(config).publish(message, { bearerToken: driverBearer });
  assert.equal(result.createdAt, serverTimestamp);
  assert.equal(result.id, message.id);
});

test('trip projection publishes the already committed revision using the backend credential', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  let request;
  global.fetch = async (_url, options) => {
    request = options;
    return { ok: true, async json() { return { data: { updateOrder: { id: 'o-1', carId: 'c-1', status: 'ACCEPTED' } } }; } };
  };

  await publishTripProjection(config, { orderId: 'o-1', carId: 'c-1', status: 'ACCEPTED', updatedAt: '2026-01-01T00:00:01.000Z' });
  const body = JSON.parse(request.body);
  assert.equal(request.headers['x-api-key'], 'backend-test-key');
  // The deployed UpdateOrderInput has no updatedAt field. It is valid only
  // in ModelOrderConditionInput; AppSync owns its generated write timestamp.
  assert.equal(Object.hasOwn(body.variables.input, 'updatedAt'), false);
  assert.deepEqual(body.variables.condition, {
    updatedAt: { eq: '2026-01-01T00:00:01.000Z' },
    status: { eq: 'ACCEPTED' }, carId: { eq: 'c-1' },
  });
  assert.match(body.query, /ModelOrderConditionInput/);
});

test('stale projection events are acknowledged without rolling state back', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async () => ({
    ok: true,
    async json() {
      return { errors: [{ errorType: 'DynamoDB:ConditionalCheckFailedException', message: 'The conditional request failed' }] };
    },
  });

  const result = await publishTripProjection(config, { orderId: 'o-1', carId: 'c-1', status: 'ACCEPTED', updatedAt: '2026-01-01T00:00:01.000Z' });
  assert.deepEqual(result, { id: 'o-1', status: 'ACCEPTED', stale: true });
});

test('claim outbox publishes equal stored state and cannot overwrite later cancellation', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  const tables = Object.fromEntries(['order', 'car', 'provider', 'balance', 'idempotency', 'lock', 'tripHistory', 'audit', 'eventOutbox', 'locationOutbox'].map(name => [name, name]));
  const plan = buildClaimPlan({ tables, driverSub: 'driver', provider: { id: 'provider' },
    car: { id: 'c-1' }, order: { id: 'o-1', status: 'PENDING' },
    idempotencyKey: 'claim', now: '2026-01-01T00:00:01.000Z' });
  const update = plan.transactItems.find(item => item.Update?.TableName === 'order').Update;
  const values = update.ExpressionAttributeValues;
  const stored = { id: update.Key.id, status: values[':accepted'], carId: values[':carId'], updatedAt: values[':now'] };
  const event = plan.transactItems.find(item => item.Put?.TableName === 'eventOutbox').Put.Item.payload;
  let publications = 0;
  global.fetch = async (_url, options) => {
    const { input, condition } = JSON.parse(options.body).variables;
    const matches = condition && Object.entries(condition).every(([key, comparison]) =>
      'eq' in comparison ? stored[key] === comparison.eq : stored[key] < comparison.lt);
    if (!matches) return { ok: true, async json() { return { errors: [{ errorType: 'DynamoDB:ConditionalCheckFailedException' }] }; } };
    Object.assign(stored, input);
    publications++;
    return { ok: true, async json() { return { data: { updateOrder: { ...stored } } }; } };
  };
  assert.equal((await publishTripProjection(config, event)).status, 'ACCEPTED');
  assert.equal(publications, 1);
  Object.assign(stored, { status: 'CANCELLED', updatedAt: '2026-01-01T00:00:02.000Z' });
  assert.equal((await publishTripProjection(config, event)).stale, true);
  assert.equal(stored.status, 'CANCELLED');
  assert.equal(publications, 1);
});

test('missing revision fails before publishing and schema errors are not swallowed as stale', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async () => { throw new Error('MUST_NOT_FETCH'); };
  await assert.rejects(publishTripProjection(config, { orderId: 'o-1', status: 'ACCEPTED' }), /TRIP_PROJECTION_REVISION_REQUIRED/);
  global.fetch = async () => ({ ok: true, async json() {
    return { errors: [{ errorType: 'ValidationError', message: 'Invalid condition input field' }] };
  } });
  await assert.rejects(publishTripProjection(config, { orderId: 'o-1', carId: 'c-1', status: 'ACCEPTED', updatedAt: '2026-01-01T00:00:01.000Z' }), { code: 'APPSYNC_PROJECTION_FAILED' });
});

test('message creation forwards the validated Cognito token and idempotently reads an existing message', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  let calls = 0;
  global.fetch = async (_url, options) => {
    calls += 1;
    assert.equal(options.headers.Authorization, driverBearer);
    assert.equal(options.headers['x-api-key'], undefined);
    if (calls === 1) {
      return { ok: true, async json() { return { errors: [{ message: 'ConditionalCheckFailedException' }] }; } };
    }
    return {
      ok: true,
      async json() {
        return { data: { getMessage: { id: 'm-1', orderId: 'o-1', senderId: 'd-1', senderRole: 'DRIVER', content: 'cipher', iv: 'iv', createdAt: '2026-01-01T00:00:00.000Z' } } };
      },
    };
  };
  const publisher = createAppSyncMessagePublisher(config);
  const result = await publisher.publish({ id: 'm-1', orderId: 'o-1', senderId: 'd-1', senderRole: 'DRIVER', content: 'cipher', iv: 'iv', createdAt: '2026-01-01T00:00:00.000Z' }, { bearerToken: driverBearer });
  assert.equal(result.id, 'm-1');
  assert.equal(calls, 2);
});

test('message publisher refuses to fall back to an AppSync API key', async () => {
  const publisher = createAppSyncMessagePublisher(config);
  await assert.rejects(
    publisher.publish({ id: 'm-1', orderId: 'o-1', senderId: 'd-1', senderRole: 'DRIVER', content: 'cipher', iv: 'iv' }),
    /APPSYNC_MESSAGE_AUTH_TOKEN_REQUIRED/,
  );
});

test('Car projection is conditional on the committed timestamp', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  let request;
  global.fetch = async (_url, options) => {
    request = options;
    return { ok: true, async json() { return { data: { updateCar: { id: 'c-1', isActive: true, orderID: 'o-1' } } }; } };
  };
  await publishCarProjection(config, {
    carId: 'c-1', carIsActive: true, orderID: 'o-1', latitude: 21.5, longitude: -104.9,
    occurredAt: '2026-01-01T00:00:00.000Z',
  });
  const body = JSON.parse(request.body);
  assert.deepEqual(body.variables.condition, { updatedAt: { eq: '2026-01-01T00:00:00.000Z' } });
  assert.equal(body.variables.input.isActive, true);
  assert.equal(body.variables.input.orderID, 'o-1');
});
