import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFinancialProjectionPlan,
  DriverFinancialProjector,
  parseFinancialOrderRecord,
} from '../src/financial/order-financial.js';

const tables = {
  order: 'orders', car: 'cars', balance: 'driver-balances',
  balanceMovement: 'driver-balance-movements', audit: 'audit',
};
const value = input => typeof input === 'number' ? { N: String(input) } : input === null ? { NULL: true } : { S: input };
const record = (overrides = {}, sequence = 'sequence-1') => ({
  eventID: `event-${sequence}`,
  eventName: 'MODIFY',
  dynamodb: {
    SequenceNumber: sequence,
    NewImage: Object.fromEntries(Object.entries({
      id: 'order-1', carId: 'car-1', status: 'COMPLETED', paymentProvider: 'STRIPE',
      paymentStatus: 'CAPTURED', paymentIntentId: 'pi_1', currency: 'MXN',
      refundStatus: 'NONE',
      amountCapturedCents: 10_000, platformFeeAmountCents: 1_200, providerEarningsAmountCents: 8_800,
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
      paymentCapturedAt: '2026-01-02T00:00:00.000Z',
      ...overrides,
    }).map(([key, field]) => [key, value(field)])),
  },
});

test('parses coherent captured card earnings in integer cents', () => {
  assert.deepEqual(parseFinancialOrderRecord(record()), {
    kind: 'CARD_EARNINGS', projectionId: 'CARD#pi_1', positionId: 'CARD_POSITION#pi_1', orderId: 'order-1', carId: 'car-1',
    paymentIntentId: 'pi_1', paymentProvider: 'STRIPE', paymentStatus: 'CAPTURED', currency: 'MXN',
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
    occurredAt: '2026-01-02T00:00:00.000Z', amountCapturedCents: 10_000,
    platformFeeAmountCents: 1_200, providerEarningsAmountCents: 8_800,
    targetProviderEarningsCents: 8_800, affectedAmountCents: null, refundAmountCents: null,
    disputeId: null, disputeAmountCents: null, disputeLostAmountCents: null,
    refundStatus: 'NONE', disputeStatus: null, orderCompromised: null,
  });
});

test('derives conservative provider positions for refunds and disputes', () => {
  const partial = parseFinancialOrderRecord(record({
    paymentStatus: 'PARTIALLY_REFUNDED', refundAmountCents: 2_500, refundStatus: 'PARTIAL',
    updatedAt: '2026-01-03T00:00:00.000Z',
  }));
  assert.equal(partial.kind, 'CARD_REFUND');
  assert.equal(partial.affectedAmountCents, 2_500);
  assert.equal(partial.targetProviderEarningsCents, 6_600);

  const open = parseFinancialOrderRecord(record({
    paymentStatus: 'DISPUTE_OPEN', disputeId: 'dp_1', disputeStatus: 'NEEDS_RESPONSE', disputeAmountCents: 5_000,
    updatedAt: '2026-01-04T00:00:00.000Z',
  }));
  assert.equal(open.kind, 'CARD_DISPUTE_HOLD');
  assert.equal(open.targetProviderEarningsCents, 4_400);

  const won = parseFinancialOrderRecord(record({
    paymentStatus: 'DISPUTE_WON', disputeId: 'dp_1', disputeStatus: 'WON', disputeAmountCents: 5_000,
    disputeLostAmountCents: 0, orderCompromised: false, refundAmountCents: 2_500, refundStatus: 'PARTIAL',
    updatedAt: '2026-01-05T00:00:00.000Z',
  }));
  assert.equal(won.kind, 'CARD_DISPUTE_RELEASE');
  assert.equal(won.targetProviderEarningsCents, 6_600);

  const combined = parseFinancialOrderRecord(record({
    paymentStatus: 'DISPUTE_OPEN', disputeId: 'dp_1', disputeStatus: 'NEEDS_RESPONSE', disputeAmountCents: 5_000,
    refundAmountCents: 2_500, refundStatus: 'PARTIAL',
    updatedAt: '2026-01-06T00:00:00.000Z',
  }));
  assert.equal(combined.affectedAmountCents, 7_500);
  assert.equal(combined.targetProviderEarningsCents, 2_200);
});

test('holds the full payable position when refund or dispute evidence is incoherent', () => {
  for (const overrides of [
    { paymentStatus: 'PARTIALLY_REFUNDED', refundAmountCents: 10_000, refundStatus: 'PARTIAL' },
    { paymentStatus: 'REFUNDED', refundAmountCents: 9_999, refundStatus: 'SUCCEEDED' },
    { paymentStatus: 'DISPUTE_OPEN', disputeId: 'dp_1', disputeStatus: 'NEEDS_RESPONSE', disputeAmountCents: null },
    { paymentStatus: 'DISPUTE_LOST', disputeId: 'dp_1', disputeStatus: 'LOST', disputeLostAmountCents: 10_001, orderCompromised: true },
  ]) {
    const risk = parseFinancialOrderRecord(record(overrides));
    assert.equal(risk.kind, 'CARD_RISK_HOLD');
    assert.equal(risk.targetProviderEarningsCents, 0);
    assert.ok(['FINANCIAL_REFUND_INVALID', 'FINANCIAL_DISPUTE_INVALID', 'FINANCIAL_CARD_STATE_INVALID'].includes(risk.financialRiskCode));
  }
});

test('does not credit a card before canonical CAPTURED status', () => {
  assert.equal(parseFinancialOrderRecord(record({ paymentStatus: 'AUTHORIZED' })), null);
  assert.equal(parseFinancialOrderRecord(record({ status: 'IN_PROGRESS' })), null);
});

test('ledger cutover permanently excludes orders created before it', () => {
  assert.equal(parseFinancialOrderRecord(record(), { cutoverAt: '2026-01-01T00:00:00.001Z' }), null);
  assert.equal(
    parseFinancialOrderRecord(record(), { cutoverAt: '2026-01-01T00:00:00.000Z' })?.projectionId,
    'CARD#pi_1',
  );
  assert.equal(
    parseFinancialOrderRecord(record({ updatedAt: '2027-01-01T00:00:00.000Z' }), {
      cutoverAt: '2026-01-01T00:00:00.001Z',
    }),
    null,
  );
});

test('fails closed instead of crediting a non-MXN amount into the MXN wallet', () => {
  assert.throws(
    () => parseFinancialOrderRecord(record({ currency: 'USD' })),
    error => error.code === 'FINANCIAL_CURRENCY_UNSUPPORTED',
  );
});

test('rejects fractional, negative, excessive, or incoherent canonical amounts', () => {
  for (const overrides of [
    { amountCapturedCents: 10_000.5 },
    { platformFeeAmountCents: -1 },
    { amountCapturedCents: 100_000_001, platformFeeAmountCents: 1, providerEarningsAmountCents: 100_000_000 },
    { providerEarningsAmountCents: 8_799 },
  ]) {
    assert.throws(() => parseFinancialOrderRecord(record(overrides)), error => error.code === 'FINANCIAL_AMOUNTS_INVALID');
  }
});

test('cash commission requires explicit CASH classification and no PaymentIntent', () => {
  const cash = parseFinancialOrderRecord(record({ paymentProvider: 'CASH', paymentIntentId: null }));
  assert.equal(cash.kind, 'CASH_COMMISSION');
  assert.equal(cash.projectionId, 'CASH#order-1');
  assert.equal(cash.paymentIntentId, null);
  assert.equal(parseFinancialOrderRecord(record({ paymentProvider: null, paymentIntentId: null })), null);
  assert.throws(
    () => parseFinancialOrderRecord(record({ paymentProvider: 'CASH', paymentIntentId: 'pi_should_not_exist' })),
    error => error.code === 'FINANCIAL_CLASSIFICATION_INVALID',
  );
});

test('card plan atomically adds provider earnings and conditions the canonical Order version', () => {
  const projection = parseFinancialOrderRecord(record());
  const plan = buildFinancialProjectionPlan({
    tables, projection, driverSub: 'driver-1',
    balanceSnapshot: { providerUserId: 'driver-1', availableCents: 0, currency: 'MXN' },
    now: '2026-01-02T00:00:01.000Z',
  });
  const [orderCheck, carCheck, movement, position, balance, audit] = plan.transactItems;
  assert.match(orderCheck.ConditionCheck.ConditionExpression, /#paymentStatus = :paymentStatus/);
  assert.match(orderCheck.ConditionCheck.ConditionExpression, /#updatedAt = :updatedAt/);
  assert.equal(carCheck.ConditionCheck.ExpressionAttributeValues[':driverSub'], 'driver-1');
  assert.match(movement.Put.Item.id, /^CARD_CHANGE#pi_1#2026-01-02T00:00:00\.000Z#[a-f0-9]{64}$/);
  assert.equal(movement.Put.Item.amountCents, 8_800);
  assert.equal(position.Put.Item.id, 'CARD_POSITION#pi_1');
  assert.equal(position.Put.Item.recognizedProviderCents, 8_800);
  assert.equal(balance.Update.ExpressionAttributeNames['#available'], 'availableCents');
  assert.equal(balance.Update.ExpressionAttributeValues[':nextAvailable'], 8_800);
  assert.equal(balance.Update.ExpressionAttributeValues[':nextCashDue'], 0);
  assert.equal(audit.Put.Item.actorRole, 'SYSTEM');
});

test('cash plan adds the platform commission exactly once, not card earnings', () => {
  const projection = parseFinancialOrderRecord(record({ paymentProvider: 'CASH', paymentIntentId: null }));
  const plan = buildFinancialProjectionPlan({
    tables, projection, driverSub: 'driver-1',
    balanceSnapshot: { providerUserId: 'driver-1', cashCommissionDueCents: 0, currency: 'MXN' },
    now: '2026-01-02T00:00:01.000Z',
  });
  const balance = plan.transactItems.find(item => item.Update?.TableName === tables.balance).Update;
  assert.equal(balance.ExpressionAttributeNames['#cashDue'], 'cashCommissionDueCents');
  assert.equal(balance.ExpressionAttributeValues[':nextCashDue'], 1_200);
  assert.match(plan.transactItems[0].ConditionCheck.ConditionExpression, /attribute_not_exists\(#paymentIntentId\)/);
});

test('first card credit preserves a rekeyed legacy available balance with CAS', () => {
  const projection = parseFinancialOrderRecord(record());
  const plan = buildFinancialProjectionPlan({
    tables, projection, driverSub: 'driver-1',
    balanceSnapshot: {
      providerUserId: 'driver-1', saldoTarjetaCents: 10_000,
      comisionEfectivoPendienteCents: 40_000, currency: 'MXN',
    },
    now: '2026-01-02T00:00:01.000Z',
  });
  const balance = plan.transactItems.find(item => item.Update?.TableName === tables.balance).Update;
  assert.equal(balance.ExpressionAttributeValues[':expectedLegacyAvailable'], 10_000);
  assert.equal(balance.ExpressionAttributeValues[':nextAvailable'], 18_800);
  assert.equal(balance.ExpressionAttributeValues[':nextCashDue'], 40_000);
  assert.match(balance.ConditionExpression, /#legacyAvailable = :expectedLegacyAvailable/);
  assert.match(balance.ConditionExpression, /#legacyCashDue = :expectedLegacyCashDue/);
  assert.match(balance.UpdateExpression, /REMOVE #legacyAvailable/);
});

class MemoryRepository {
  constructor() {
    this.car = { id: 'car-1', userId: 'driver-1' };
    this.order = {
      id: 'order-1', carId: 'car-1', status: 'COMPLETED', paymentProvider: 'STRIPE', paymentStatus: 'CAPTURED',
      paymentIntentId: 'pi_1', currency: 'MXN', amountCapturedCents: 10_000,
      platformFeeAmountCents: 1_200, providerEarningsAmountCents: 8_800, updatedAt: '2026-01-02T00:00:00.000Z',
    };
    this.movements = new Map();
    this.availableCents = 0;
    this.cashCommissionDueCents = 0;
    this.transactions = 0;
  }
  async getCar() { return this.car; }
  async getOrder() { return this.order; }
  async getDriverBalance() {
    return {
      providerUserId: 'driver-1', availableCents: this.availableCents,
      cashCommissionDueCents: this.cashCommissionDueCents, currency: 'MXN',
    };
  }
  async getFinancialMovement(id) { return this.movements.get(id) ?? null; }
  async executeTransaction(plan) {
    if (this.movements.has(plan.movement.id)) throw Object.assign(new Error('duplicate'), { code: 'TRANSACTION_CONFLICT' });
    this.transactions += 1;
    this.movements.set(plan.movement.id, plan.movement);
    if (plan.position) {
      this.movements.set(plan.position.id, plan.position);
      this.availableCents += plan.result.deltaCents;
    } else {
      this.cashCommissionDueCents += plan.movement.amountCents;
    }
  }
}

test('duplicate card events result in exactly one balance movement and credit', async () => {
  const repository = new MemoryRepository();
  const projector = new DriverFinancialProjector({ repository, tables, clock: () => new Date('2026-01-02T00:00:01.000Z') });
  const projection = parseFinancialOrderRecord(record());

  const results = await Promise.all([projector.project(projection), projector.project(projection)]);

  assert.equal(results.filter(result => result.replayed === false).length, 1);
  assert.equal(results.filter(result => result.replayed === true).length, 1);
  assert.equal(repository.movements.size, 2);
  assert.equal(repository.availableCents, 8_800);
  assert.equal(repository.transactions, 1);
});

test('the same PaymentIntent cannot credit a second Order', async () => {
  const repository = new MemoryRepository();
  const projector = new DriverFinancialProjector({ repository, tables });
  await projector.project(parseFinancialOrderRecord(record()));
  const secondOrder = parseFinancialOrderRecord(record({ id: 'order-2' }, 'sequence-2'));

  await assert.rejects(
    projector.project(secondOrder),
    error => error.code === 'FINANCIAL_IDEMPOTENCY_CONFLICT',
  );
  assert.equal(repository.availableCents, 8_800);
  assert.equal(repository.movements.size, 2);
});

test('duplicate cash events charge the commission exactly once', async () => {
  const repository = new MemoryRepository();
  const projector = new DriverFinancialProjector({ repository, tables });
  const projection = parseFinancialOrderRecord(record({ paymentProvider: 'CASH', paymentIntentId: null }));

  await projector.project(projection);
  await projector.project(projection);

  assert.equal(repository.cashCommissionDueCents, 1_200);
  assert.equal(repository.movements.size, 1);
});

test('refund changes reconcile the recognized card position without double debits', async () => {
  const repository = new MemoryRepository();
  const projector = new DriverFinancialProjector({ repository, tables, clock: () => new Date('2026-01-06T00:00:00.000Z') });
  await projector.project(parseFinancialOrderRecord(record()));

  const partial = parseFinancialOrderRecord(record({
    paymentStatus: 'PARTIALLY_REFUNDED', refundAmountCents: 2_500, refundStatus: 'PARTIAL',
    updatedAt: '2026-01-03T00:00:00.000Z',
  }));
  const first = await projector.project(partial);
  const replay = await projector.project(partial);
  assert.equal(first.deltaCents, -2_200);
  assert.equal(replay.replayed, true);
  assert.equal(repository.availableCents, 6_600);

  const full = parseFinancialOrderRecord(record({
    paymentStatus: 'REFUNDED', refundAmountCents: 10_000, refundStatus: 'SUCCEEDED',
    updatedAt: '2026-01-04T00:00:00.000Z',
  }));
  const completed = await projector.project(full);
  assert.equal(completed.deltaCents, -6_600);
  assert.equal(repository.availableCents, 0);
});

test('a won dispute releases only the amount previously held', async () => {
  const repository = new MemoryRepository();
  const projector = new DriverFinancialProjector({ repository, tables, clock: () => new Date('2026-01-06T00:00:00.000Z') });
  await projector.project(parseFinancialOrderRecord(record()));
  const hold = await projector.project(parseFinancialOrderRecord(record({
    paymentStatus: 'DISPUTE_OPEN', disputeId: 'dp_1', disputeStatus: 'NEEDS_RESPONSE', disputeAmountCents: 5_000,
    updatedAt: '2026-01-03T00:00:00.000Z',
  })));
  assert.equal(hold.deltaCents, -4_400);
  assert.equal(repository.availableCents, 4_400);

  const release = await projector.project(parseFinancialOrderRecord(record({
    paymentStatus: 'DISPUTE_WON', disputeId: 'dp_1', disputeStatus: 'WON', disputeAmountCents: 5_000,
    disputeLostAmountCents: 0, orderCompromised: false,
    updatedAt: '2026-01-04T00:00:00.000Z',
  })));
  assert.equal(release.deltaCents, 4_400);
  assert.equal(repository.availableCents, 8_800);
});

test('a legacy one-time card credit is adjusted without crediting it again', async () => {
  const repository = new MemoryRepository();
  repository.movements.set('CARD#pi_1', {
    id: 'CARD#pi_1', providerUserId: 'driver-1', orderId: 'order-1', paymentIntentId: 'pi_1',
    type: 'CARD_EARNINGS', amountCents: 8_800, currency: 'MXN',
    sourceOrderUpdatedAt: '2026-01-02T00:00:00.000Z',
  });
  repository.availableCents = 8_800;
  const projector = new DriverFinancialProjector({ repository, tables, clock: () => new Date('2026-01-06T00:00:00.000Z') });

  const result = await projector.project(parseFinancialOrderRecord(record({
    paymentStatus: 'PARTIALLY_REFUNDED', refundAmountCents: 2_500, refundStatus: 'PARTIAL',
    updatedAt: '2026-01-03T00:00:00.000Z',
  })));

  assert.equal(result.deltaCents, -2_200);
  assert.equal(repository.availableCents, 6_600);
  assert.equal(repository.movements.get('CARD_POSITION#pi_1').recognizedProviderCents, 6_600);
});
