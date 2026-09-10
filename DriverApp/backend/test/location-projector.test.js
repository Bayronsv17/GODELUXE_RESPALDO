import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocationProjectionHandler } from '../src/projectors/location.js';

const record = {
  eventID: 'event-1',
  eventName: 'INSERT',
  dynamodb: {
    SequenceNumber: 'sequence-1',
    NewImage: {
      carId: { S: 'car-1' },
      driverSub: { S: 'driver-1' },
      isAvailable: { BOOL: true },
      carIsActive: { BOOL: true },
      orderID: { NULL: true },
      latitude: { N: '21.5' },
      longitude: { N: '-104.9' },
      occurredAt: { S: '2026-01-01T00:00:00.000Z' },
    },
  },
};

const unmarshall = image => Object.fromEntries(Object.entries(image).map(([key, field]) => [
  key,
  field.S ?? (field.N === undefined ? (field.BOOL ?? null) : Number(field.N)),
]));

test('projects one committed canonical DynamoDB location to AppSync subscriptions', async () => {
  const projected = [];
  const handler = createLocationProjectionHandler({
    projectCar: async item => { projected.push(item); },
    unmarshall,
  });
  const result = await handler({ Records: [record] });
  assert.deepEqual(result, { batchItemFailures: [] });
  assert.equal(projected[0].carId, 'car-1');
  assert.equal(projected[0].carIsActive, true);
});

test('acknowledges irrelevant stream records without publishing', async () => {
  let appSyncCalls = 0;
  const handler = createLocationProjectionHandler({
    projectCar: async () => { appSyncCalls += 1; },
    unmarshall,
  });
  const remove = structuredClone(record);
  remove.eventName = 'REMOVE';

  assert.deepEqual(await handler({ Records: [remove] }), { batchItemFailures: [] });
  assert.equal(appSyncCalls, 0);
});

test('requests only the failed stream item when AppSync projection fails', async () => {
  let appSyncCalls = 0;
  const handler = createLocationProjectionHandler({
    projectCar: async () => { appSyncCalls += 1; throw new Error('AppSync unavailable'); },
    unmarshall,
  });
  const originalError = console.error;
  console.error = () => undefined;
  try {
    const result = await handler({ Records: [record] });
    assert.deepEqual(result, { batchItemFailures: [{ itemIdentifier: 'sequence-1' }] });
    assert.equal(appSyncCalls, 1);
  } finally {
    console.error = originalError;
  }
});
