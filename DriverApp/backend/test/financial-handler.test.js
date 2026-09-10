import assert from 'node:assert/strict';
import test from 'node:test';
import { createFinancialProjectionHandler } from '../src/projectors/financial.js';

const value = input => typeof input === 'number' ? { N: String(input) } : { S: input };
const cardRecord = (paymentStatus, sequence, earnings = 8_800) => ({
  eventName: 'MODIFY',
  dynamodb: {
    SequenceNumber: sequence,
    NewImage: Object.fromEntries(Object.entries({
      id: 'order-1', carId: 'car-1', status: 'COMPLETED', paymentProvider: 'STRIPE', paymentStatus,
      paymentIntentId: 'pi_1', currency: 'MXN', amountCapturedCents: 10_000,
      platformFeeAmountCents: 1_200, providerEarningsAmountCents: earnings,
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
    }).map(([key, field]) => [key, value(field)])),
  },
});

test('partial batch ignores uncaptured card and retries invalid amounts only', async () => {
  const projected = [];
  const handler = createFinancialProjectionHandler({
    projector: { async project(projection) { projected.push(projection); return { replayed: false }; } },
  });
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await handler({ Records: [
      cardRecord('AUTHORIZED', 'not-captured'),
      cardRecord('CAPTURED', 'captured'),
      cardRecord('CAPTURED', 'invalid', 8_799),
    ] });
    assert.deepEqual(result, {
      batchItemFailures: [{ itemIdentifier: 'invalid' }],
      projected: 1, replayed: 0, stale: 0, ignored: 1,
    });
    assert.equal(projected.length, 1);
    assert.equal(projected[0].kind, 'CARD_EARNINGS');
  } finally {
    console.error = originalError;
  }
});

test('stream handler ignores legacy orders even when they are modified after cutover', async () => {
  let projections = 0;
  const handler = createFinancialProjectionHandler({
    cutoverAt: '2026-02-01T00:00:00.000Z',
    projector: { async project() { projections += 1; return { replayed: false }; } },
  });
  const oldUpdatedLater = cardRecord('CAPTURED', 'legacy');
  oldUpdatedLater.dynamodb.NewImage.updatedAt = value('2027-01-01T00:00:00.000Z');
  const result = await handler({ Records: [oldUpdatedLater] });
  assert.equal(result.ignored, 1);
  assert.equal(result.projected, 0);
  assert.equal(projections, 0);
});
