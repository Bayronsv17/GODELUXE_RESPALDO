import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPassengerCancellationStreamHandler,
  createPassengerCancellationSweepHandler,
} from '../src/projectors/passenger-cancellation.js';

const cancellationRecord = (sequence = 'sequence-1') => ({
  eventID: 'event-1', eventName: 'MODIFY',
  dynamodb: {
    SequenceNumber: sequence,
    OldImage: {
      id: { S: 'order-1' }, status: { S: 'ACCEPTED' }, carId: { S: 'car-1' },
      createdAt: { S: '2026-01-01T00:00:00.000Z' }, updatedAt: { S: '2026-01-01T01:00:00.000Z' },
    },
    NewImage: {
      id: { S: 'order-1' }, status: { S: 'CANCELLED' }, carId: { S: 'car-1' },
      createdAt: { S: '2026-01-01T00:00:00.000Z' }, updatedAt: { S: '2026-01-02T00:00:00.000Z' },
    },
  },
});

test('stream handler reports only failed cancellation records for retry', async () => {
  const reconciler = { async reconcile(value) {
    if (value.sourceEventId === 'event-fail') throw Object.assign(new Error('retry'), { code: 'RETRY' });
    return { replayed: false };
  } };
  const handler = createPassengerCancellationStreamHandler({ reconciler });
  const failing = { ...cancellationRecord('sequence-fail'), eventID: 'event-fail' };
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await handler({ Records: [cancellationRecord(), failing, { eventName: 'INSERT' }] });
    assert.deepEqual(result, {
      batchItemFailures: [{ itemIdentifier: 'sequence-fail' }],
      reconciled: 1, replayed: 0, stale: 0, ignored: 1,
    });
  } finally {
    console.error = originalError;
  }
});

test('bounded sweep uses and advances its internal cursor after successful review', async () => {
  const calls = [];
  const repository = {
    async getCancellationSweepCursor() { return 'cursor-before'; },
    async listCancelledOrders(query) {
      calls.push(query);
      return {
        items: [{ id: 'order-1', carId: 'car-1', status: 'CANCELLED', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' }],
        nextToken: 'cursor-after',
      };
    },
    async setCancellationSweepCursor(nextToken, now) { calls.push({ nextToken, now }); },
  };
  const handler = createPassengerCancellationSweepHandler({
    repository,
    reconciler: { async reconcile() { return { replayed: true }; } },
    limit: 25,
    clock: () => new Date('2026-01-03T00:00:00.000Z'),
  });

  const result = await handler();

  assert.deepEqual(calls, [
    { limit: 25, nextToken: 'cursor-before' },
    { nextToken: 'cursor-after', now: '2026-01-03T00:00:00.000Z' },
  ]);
  assert.deepEqual(result, { inspected: 1, reconciled: 0, replayed: 1, stale: 0, ignored: 0, hasMore: true });
});

test('sweep does not advance its cursor after a reconciliation failure', async () => {
  let cursorWrites = 0;
  const repository = {
    async getCancellationSweepCursor() { return null; },
    async listCancelledOrders() {
      return { items: [{ id: 'order-1', carId: 'car-1', status: 'CANCELLED', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' }], nextToken: 'next' };
    },
    async setCancellationSweepCursor() { cursorWrites += 1; },
  };
  const handler = createPassengerCancellationSweepHandler({
    repository,
    reconciler: { async reconcile() { throw new Error('failed'); } },
    limit: 10,
  });

  await assert.rejects(handler(), /failed/);
  assert.equal(cursorWrites, 0);
});
