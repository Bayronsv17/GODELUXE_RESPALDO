import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOrderPushData, normalizeServiceType, parsePendingOrderRecord } from '../src/push/order-offer.js';

const now = Date.parse('2026-01-02T03:04:30.000Z');
const record = (overrides = {}) => ({
  eventID: 'stream-event-1',
  eventName: 'INSERT',
  dynamodb: {
    NewImage: {
      id: { S: 'order-1' },
      status: { S: 'PENDING' },
      paymentProvider: { S: 'CARD' },
      paymentStatus: { S: 'AUTHORIZED' }, paymentIntentId: { S: 'pi_test' },
      type: { S: 'select' },
      createdAt: { S: '2026-01-02T03:04:05.000Z' },
      ...overrides,
    },
  },
});

test('parses only a fresh unassigned INSERT PENDING order', () => {
  const offer = parsePendingOrderRecord(record(), { now, ttlSeconds: 60 });
  assert.deepEqual(offer, {
    type: 'NEW_ORDER',
    orderId: 'order-1',
    offerId: 'stream-event-1',
    offerKind: 'INITIAL',
    orderType: 'Go Select',
    paymentProvider: 'CARD',
    createdAt: '2026-01-02T03:04:05.000Z',
    expiresAt: '2026-01-02T03:05:05.000Z',
  });
  assert.deepEqual(buildOrderPushData(offer), {
    type: 'NEW_ORDER', orderId: 'order-1', offerId: 'stream-event-1', offerKind: 'INITIAL',
    orderType: 'Go Select', paymentProvider: 'CARD', createdAt: '2026-01-02T03:04:05.000Z', expiresAt: '2026-01-02T03:05:05.000Z',
  });
});

test('ignores non-insert, assigned, non-pending, stale, and unsupported orders', () => {
  assert.equal(parsePendingOrderRecord({ ...record(), eventName: 'MODIFY' }, { now }), null);
  assert.equal(parsePendingOrderRecord(record({ carId: { S: 'car-1' } }), { now }), null);
  assert.equal(parsePendingOrderRecord(record({ status: { S: 'ACCEPTED' } }), { now }), null);
  assert.equal(parsePendingOrderRecord(record({ createdAt: { S: '2026-01-02T03:00:00.000Z' } }), { now }), null);
  assert.equal(parsePendingOrderRecord(record({ type: { S: 'spaceship' } }), { now }), null);
});

test('ignores pre-cutover orders even when a scheduled trip activates later', () => {
  const offer = parsePendingOrderRecord({
    eventID: 'legacy-activation',
    eventName: 'MODIFY',
    dynamodb: {
      OldImage: { id: { S: 'legacy-order' }, status: { S: 'SCHEDULED' } },
      NewImage: {
        id: { S: 'legacy-order' }, status: { S: 'PENDING' }, type: { S: 'Go Select' },
        paymentProvider: { S: 'CARD' }, createdAt: { S: '2026-01-01T00:00:00.000Z' },
        updatedAt: { S: '2026-01-02T03:04:05.000Z' },
      },
    },
  }, { now, ttlSeconds: 60, cutoverAt: '2026-01-01T00:00:00.001Z' });
  assert.equal(offer, null);
});

test('dispatches an offer when a scheduled Order is activated to PENDING', () => {
  const offer = parsePendingOrderRecord({
    eventID: 'activation-1',
    eventName: 'MODIFY',
    dynamodb: {
      OldImage: { id: { S: 'order-scheduled' }, status: { S: 'SCHEDULED' } },
      NewImage: {
        id: { S: 'order-scheduled' }, status: { S: 'PENDING' }, type: { S: 'Go Select' },
        paymentProvider: { S: 'CARD' },
        paymentStatus: { S: 'AUTHORIZED' }, paymentIntentId: { S: 'pi_test' },
        createdAt: { S: '2026-01-01T00:00:00.000Z' }, updatedAt: { S: '2026-01-02T03:04:05.000Z' },
      },
    },
  }, { now, ttlSeconds: 60 });

  assert.equal(offer.createdAt, '2026-01-02T03:04:05.000Z');
  assert.equal(offer.expiresAt, '2026-01-02T03:05:05.000Z');
});

test('does not redispatch an unrelated MODIFY while an Order remains PENDING', () => {
  const offer = parsePendingOrderRecord({
    eventName: 'MODIFY',
    dynamodb: {
      OldImage: { id: { S: 'order-1' }, status: { S: 'PENDING' }, paymentProvider: { S: 'CARD' } },
      NewImage: { id: { S: 'order-1' }, status: { S: 'PENDING' }, paymentProvider: { S: 'CARD' }, type: { S: 'Go Select' }, createdAt: { S: '2026-01-02T03:04:05.000Z' } },
    },
  }, { now });
  assert.equal(offer, null);
});

test('push waits for authorization and emits once when payment becomes ready', () => {
  const pending = record({ paymentStatus: { S: 'REQUIRES_PAYMENT_METHOD' } });
  assert.equal(parsePendingOrderRecord(pending, { now }), null);
  const ready = record().dynamodb.NewImage;
  const transition = { eventID: 'payment-ready', eventName: 'MODIFY', dynamodb: { OldImage: pending.dynamodb.NewImage, NewImage: ready } };
  const offer = parsePendingOrderRecord(transition, { now });
  assert.equal(offer.paymentProvider, 'CARD');
  assert.equal(offer.expiresAt, '2026-01-02T03:05:05.000Z');
  assert.equal(parsePendingOrderRecord({ ...transition, dynamodb: { OldImage: ready, NewImage: { ...ready, updatedAt: { S: new Date(now).toISOString() } } } }, { now }), null);
  const expired = record({ createdAt: { S: '2026-01-02T03:00:00.000Z' }, updatedAt: { S: '2026-01-02T03:00:00.000Z' } }).dynamodb.NewImage;
  assert.equal(parsePendingOrderRecord({ ...transition, dynamodb: { OldImage: pending.dynamodb.NewImage, NewImage: expired } }, { now }), null);
});

test('normalizes the service aliases shared by orders and cars', () => {
  assert.equal(normalizeServiceType('BLACK'), 'Go Deluxe');
  assert.equal(normalizeServiceType('Go Crew'), 'Go Crew');
  assert.equal(normalizeServiceType('moto'), 'Go Moto');
});
