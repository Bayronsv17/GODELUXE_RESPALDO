import assert from 'node:assert/strict';
import test from 'node:test';
import { createOrderPushDispatcher } from '../src/push/dispatcher.js';
import { createOrderPushHandler } from '../src/projectors/order-push.js';

const orderRecord = (eventID = 'event-1') => ({
  eventID,
  eventName: 'INSERT',
  dynamodb: { NewImage: {
    originLatitude: { N: '21.5' }, originLongitude: { N: '-104.9' },
    id: { S: 'order-1' }, status: { S: 'PENDING' }, type: { S: 'Go Select' }, paymentProvider: { S: 'CARD' },
    paymentStatus: { S: 'AUTHORIZED' }, paymentIntentId: { S: 'pi_test' },
    createdAt: { S: '2026-01-02T03:04:05.000Z' },
  } },
});

test('dispatches one compatible NEW_ORDER payload per unique session token', async () => {
  const sent = [];
  const dispatcher = createOrderPushDispatcher({
    targetRepository: { async listEligiblePushTargets() {
      return [{ latitude: 21.5, longitude: -104.9, fcmToken: 'session-token-a' }, { latitude: 21.5, longitude: -104.9, fcmToken: 'session-token-a' }, { latitude: 21.5, longitude: -104.9, fcmToken: '' }];
    } },
    fcm: { async send(message) { sent.push(message); return { messageId: 'message-1' }; } },
    ttlSeconds: 60,
    clock: () => Date.parse('2026-01-02T03:04:30.000Z'),
  });

  const result = await dispatcher.dispatchRecord(orderRecord());

  assert.equal(result.sent, 1);
  assert.deepEqual(sent, [{
    token: 'session-token-a',
    ttlSeconds: 60,
    collapseKey: 'order-order-1',
    data: {
      type: 'NEW_ORDER', orderId: 'order-1', offerId: 'event-1', offerKind: 'INITIAL',
      orderType: 'Go Select', paymentProvider: 'CARD', createdAt: '2026-01-02T03:04:05.000Z', expiresAt: '2026-01-02T03:05:05.000Z',
    },
  }]);
});

test('reports a record failure without returning session tokens', async () => {
  const dispatcher = createOrderPushDispatcher({
    targetRepository: { async listEligiblePushTargets() { return [{ latitude: 21.5, longitude: -104.9, fcmToken: 'secret-session-token' }]; } },
    fcm: { async send() { throw Object.assign(new Error('delivery failed'), { code: 'FCM_SEND_FAILED' }); } },
    clock: () => Date.parse('2026-01-02T03:04:30.000Z'),
  });
  const handler = createOrderPushHandler({ dispatcher });
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await handler({ Records: [orderRecord('failed-event')] });
    assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: 'failed-event' }]);
    assert.equal(JSON.stringify(result).includes('secret-session-token'), false);
  } finally {
    console.error = originalError;
  }
});

test('uses the DynamoDB sequence number for partial batch retry', async () => {
  const handler = createOrderPushHandler({
    dispatcher: { async dispatchRecord() { throw Object.assign(new Error('failed'), { code: 'FCM_SEND_FAILED' }); } },
  });
  const originalError = console.error;
  console.error = () => {};
  try {
    const retryRecord = { ...orderRecord('event-id'), dynamodb: { ...orderRecord().dynamodb, SequenceNumber: 'sequence-123' } };
    const result = await handler({ Records: [retryRecord] });
    assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: 'sequence-123' }]);
  } finally {
    console.error = originalError;
  }
});

test('handler acknowledges irrelevant records without calling FCM', async () => {
  let calls = 0;
  const dispatcher = createOrderPushDispatcher({
    targetRepository: { async listEligiblePushTargets() { throw new Error('should not load targets'); } },
    fcm: { async send() { calls += 1; } },
    clock: () => Date.parse('2026-01-02T03:04:30.000Z'),
  });
  const handler = createOrderPushHandler({ dispatcher });

  const result = await handler({ Records: [{ ...orderRecord(), eventName: 'MODIFY' }] });

  assert.deepEqual(result, { batchItemFailures: [], dispatched: 0, ignored: 1 });
  assert.equal(calls, 0);
});

test('dispatcher never sends a pre-cutover order', async () => {
  let targetReads = 0;
  const dispatcher = createOrderPushDispatcher({
    targetRepository: { async listEligiblePushTargets() { targetReads += 1; return []; } },
    fcm: { async send() {} },
    cutoverAt: '2026-01-02T03:04:05.001Z',
    clock: () => Date.parse('2026-01-02T03:04:30.000Z'),
  });
  assert.deepEqual(await dispatcher.dispatchRecord(orderRecord()), { ignored: true, sent: 0, failed: 0 });
  assert.equal(targetReads, 0);
});

test('does not notify distant drivers or drivers with missing GPS', async () => {
  const sent = [];
  const dispatcher = createOrderPushDispatcher({
    targetRepository: { async listEligiblePushTargets() { return [
      { latitude: 21.5, longitude: -104.9, fcmToken: 'near' },
      { latitude: 22, longitude: -104.9, fcmToken: 'far' },
      { fcmToken: 'missing' },
    ]; } },
    fcm: { async send(message) { sent.push(message.token); } },
    clock: () => Date.parse('2026-01-02T03:04:30.000Z'),
  });
  await dispatcher.dispatchRecord(orderRecord());
  assert.deepEqual(sent, ['near']);
});
