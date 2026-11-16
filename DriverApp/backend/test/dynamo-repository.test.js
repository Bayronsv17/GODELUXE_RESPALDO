import assert from 'node:assert/strict';
import test from 'node:test';
import { createDynamoRepository } from '../src/adapters/dynamo-repository.js';

class Command {
  constructor(input) { this.input = input; }
}
class BatchGetCommand extends Command {}
class GetCommand extends Command {}
class PutCommand extends Command {}
class QueryCommand extends Command {}
class ScanCommand extends Command {}
class TransactWriteCommand extends Command {}
class UpdateCommand extends Command {}

const sdk = {
  BatchGetCommand,
  DynamoDBClient: class {},
  DynamoDBDocumentClient: { from: () => { throw new Error('injected client expected'); } },
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
};

const config = (indexes = {}) => ({
  region: 'us-east-1',
  tables: {
    order: 'orders', car: 'cars', provider: 'providers', lock: 'locks',
    session: 'sessions', idempotency: 'idempotency', offerDecline: '',
    balance: 'balances', balanceMovement: 'balance-movements', tripHistory: 'trip-history',
    payout: 'payouts', audit: 'audits', message: 'messages',
  },
  indexes,
});

test('Stripe creation reservation retains one key for concurrent retries and rejects changed request bodies', async () => {
  let stored;
  let writes = 0;
  const fingerprint = 'a'.repeat(64);
  const repository = await createDynamoRepository(config(), { async send(command) {
    assert.ok(command instanceof UpdateCommand);
    assert.match(command.input.ConditionExpression, /#userId = :driverSub/);
    assert.match(command.input.ConditionExpression, /stripeCreationRequestHash = :fingerprint/);
    assert.match(command.input.ConditionExpression, /attribute_not_exists\(stripeAccountId\)/);
    assert.match(command.input.UpdateExpression, /stripeCreationKey = if_not_exists/);
    const values = command.input.ExpressionAttributeValues;
    if (stored && stored.stripeCreationRequestHash !== values[':fingerprint']) throw Object.assign(new Error('conflict'), { name: 'ConditionalCheckFailedException' });
    stored ??= { userId: values[':driverSub'], stripeCreationRequestHash: values[':fingerprint'], stripeCreationKey: values[':key'] };
    writes++;
    return { Attributes: stored };
  } }, sdk);
  const keys = await Promise.all([1, 2].map(() => repository.reserveStripeCreation('provider-1', 'driver-1', fingerprint, '2026-10-27T00:00:00Z')));
  assert.equal(keys[0], keys[1]);
  assert.equal(writes, 2);
  await assert.rejects(repository.reserveStripeCreation('provider-1', 'driver-1', 'b'.repeat(64), '2026-10-27T00:00:00Z'), error => error.code === 'STRIPE_ACCOUNT_BINDING_FAILED');
  assert.equal(stored.stripeCreationRequestHash, fingerprint);
});

test('offers wait for card payment readiness on scans and status indexes', async () => {
  const now = '2026-09-05T06:00:00.000Z';
  for (const indexes of [{}, { orderStatus: 'byStatus' }]) {
    let order = { id: 'payment-race', originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING', createdAt: now };
    const client = { async send(command) {
      if (command instanceof GetCommand) return { Item: { ...order } };
      return { Items: [{ ...order }] };
    } };
    const repository = await createDynamoRepository(config(indexes), client, sdk);
    const query = { lat: 21.5, lng: -104.9, limit: 25, now, offerTtlSeconds: 60 };
    assert.deepEqual((await repository.listOffers('driver', query)).items, []);
    order = { ...order, paymentProvider: 'STRIPE', paymentIntentId: 'pi_test', paymentStatus: 'REQUIRES_PAYMENT_METHOD' };
    assert.deepEqual((await repository.listOffers('driver', query)).items, []);
    order.paymentStatus = 'AUTHORIZED';
    assert.deepEqual((await repository.listOffers('driver', query)).items.map(item => item.id), ['payment-race']);
    order.paymentStatus = 'CANCELLED';
    assert.deepEqual((await repository.listOffers('driver', query)).items, []);
  }
});

test('averages only valid completed passenger ratings linked through backend-owned driver history', async () => {
  const calls = [];
  const client = {
    async send(command) {
      calls.push(command);
      if (command instanceof QueryCommand) {
        return { Items: [
          { orderId: 'order-1', carId: 'car-1' },
          { orderId: 'order-2', carId: 'car-1' },
          { orderId: 'order-3', carId: 'car-1' },
          { orderId: 'order-4', carId: 'car-1' },
        ] };
      }
      if (command instanceof BatchGetCommand) {
        return { Responses: { orders: [
          { id: 'order-1', status: 'COMPLETED', carId: 'car-1', providerRating: 5 },
          { id: 'order-2', status: 'COMPLETED', carId: 'car-1', providerRating: 4 },
          { id: 'order-3', status: 'COMPLETED', carId: 'car-2', providerRating: 1 },
          { id: 'order-4', status: 'COMPLETED', carId: 'car-1', providerRating: 5.5 },
        ] } };
      }
      throw new Error(`Unexpected ${command.constructor.name}`);
    },
  };
  const repository = await createDynamoRepository(config(), client, sdk);

  const summary = await repository.getDriverRatingSummary('driver-1');

  assert.deepEqual(summary, { ratingTotal: 9, ratingCount: 2 });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].input.TableName, 'trip-history');
  assert.equal(calls[0].input.KeyConditionExpression, '#driverSub = :driverSub');
  assert.equal(calls[0].input.ExpressionAttributeValues[':driverSub'], 'driver-1');
  assert.equal(calls[0].input.ConsistentRead, true);
  assert.deepEqual(calls[1].input.RequestItems.orders.Keys, [
    { id: 'order-1' }, { id: 'order-2' }, { id: 'order-3' }, { id: 'order-4' },
  ]);
  assert.equal(calls[1].input.RequestItems.orders.ConsistentRead, true);
  assert.match(calls[1].input.RequestItems.orders.ProjectionExpression, /#providerRating/);
});

test('falls back to a bounded Provider scan when no userId GSI exists', async () => {
  const calls = [];
  const client = {
    async send(command) {
      calls.push(command);
      if (command instanceof GetCommand) return {};
      if (command instanceof ScanCommand) {
        return { Items: [{ id: 'provider-1', userId: 'driver-sub', status: 'APPROVED' }] };
      }
      throw new Error(`Unexpected command ${command.constructor.name}`);
    },
  };
  const repository = await createDynamoRepository(config(), client, sdk);

  const provider = await repository.getProvider('driver-sub');

  assert.equal(provider.id, 'provider-1');
  assert.equal(calls.some(command => command instanceof QueryCommand), false);
  const scan = calls.find(command => command instanceof ScanCommand);
  assert.equal(scan.input.TableName, 'providers');
  assert.equal(scan.input.FilterExpression, '#key = :value');
  assert.equal(scan.input.ExpressionAttributeValues[':value'], 'driver-sub');
});

test('lists at most two driver Cars through the user index compatibility boundary', async () => {
  const calls = [];
  const client = {
    async send(command) {
      calls.push(command);
      if (command instanceof QueryCommand) {
        return { Items: [{ id: 'car-1', userId: 'driver-1' }, { id: 'car-2', userId: 'driver-1' }] };
      }
      throw new Error(`Unexpected command ${command.constructor.name}`);
    },
  };
  const repository = await createDynamoRepository(config({ carUser: 'byUser' }), client, sdk);

  const cars = await repository.listCarsByDriver('driver-1');
  assert.equal(cars.length, 2);
  assert.equal(calls[0].input.IndexName, 'byUser');
  assert.equal(calls[0].input.Limit, 2);
});

test('paginates the bounded Order scan when no status GSI exists', async () => {
  const scans = [];
  const client = {
    async send(command) {
      if (!(command instanceof ScanCommand)) throw new Error(`Unexpected command ${command.constructor.name}`);
      scans.push(command.input);
      if (scans.length === 1) return { Items: [], LastEvaluatedKey: { id: 'cursor-1' } };
      return {
        Items: [{ id: 'order-1', originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING', paymentProvider: 'CASH', carId: null, type: 'Go Select', createdAt: '2026-09-04T18:00:00.000Z' }],
      };
    },
  };
  const repository = await createDynamoRepository(config(), client, sdk);

  const result = await repository.listOffers('driver-sub', { lat: 21.5, lng: -104.9, limit: 1 });

  assert.deepEqual(result.items.map(item => item.id), ['order-1']);
  assert.equal(result.nextToken, null);
  assert.equal(scans.length, 2);
  assert.deepEqual(scans[1].ExclusiveStartKey, { id: 'cursor-1' });
  assert.equal(scans[0].FilterExpression, '#status = :pending');
});

test('falls back to the Order scan when a configured legacy GSI is unavailable', async () => {
  const calls = [];
  const client = {
    async send(command) {
      calls.push(command);
      if (command instanceof QueryCommand) {
        throw Object.assign(new Error('The table does not have the specified index'), { name: 'ValidationException' });
      }
      if (command instanceof ScanCommand) {
        return { Items: [{ id: 'order-2', originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING', paymentProvider: 'CASH', carId: null, type: 'Go Select', createdAt: '2026-09-04T18:00:00.000Z' }] };
      }
      if (command instanceof GetCommand) return { Item: { id: 'order-2', originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING', paymentProvider: 'CASH', carId: null, type: 'Go Select', createdAt: '2026-09-04T18:00:00.000Z' } };
      throw new Error(`Unexpected command ${command.constructor.name}`);
    },
  };
  const repository = await createDynamoRepository(config({ orderStatus: 'legacy-status-index' }), client, sdk);

  const result = await repository.listOffers('driver-sub', { lat: 21.5, lng: -104.9, limit: 10 });

  assert.deepEqual(result.items.map(item => item.id), ['order-2']);
  assert.equal(calls.filter(command => command instanceof QueryCommand).length, 1);
  assert.equal(calls.filter(command => command instanceof ScanCommand).length, 1);
});

test('filters old offers even when their metadata was refreshed and returns a fixed deadline', async () => {
  const now = '2026-09-05T06:00:00.000Z';
  const client = { async send(command) {
    assert.ok(command instanceof ScanCommand);
    assert.equal(command.input.ConsistentRead, true);
    return { Items: [
      { id: 'old', originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING', paymentProvider: 'CASH', createdAt: '2026-09-04T06:00:00.000Z', updatedAt: now },
      { id: 'current', originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING', paymentProvider: 'CASH', createdAt: now },
      { id: 'undated', originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING', paymentProvider: 'CASH' },
    ] };
  } };
  const repository = await createDynamoRepository(config(), client, sdk);
  const page = await repository.listOffers('driver', { lat: 21.5, lng: -104.9, limit: 25, now, offerTtlSeconds: 60 });
  assert.deepEqual(page.items.map(order => order.id), ['current']);
  assert.equal(page.items[0].offerExpiresAt, '2026-09-05T06:01:00.000Z');
});

test('does not expose an index ghost after the canonical Order was cancelled', async () => {
  const client = { async send(command) {
    if (command instanceof QueryCommand) return { Items: [{ id: 'cancelled', originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING' }] };
    assert.ok(command instanceof GetCommand);
    assert.equal(command.input.ConsistentRead, true);
    return { Item: { id: 'cancelled', status: 'CANCELLED' } };
  } };
  const repository = await createDynamoRepository(config({ orderStatus: 'byStatus' }), client, sdk);
  assert.deepEqual((await repository.listOffers('driver', { lat: 21.5, lng: -104.9, limit: 25 })).items, []);
});

test('offer discovery reads configured declines without using the reserved TTL word directly', async () => {
  const backendConfig = config();
  backendConfig.tables.offerDecline = 'declines';
  const client = {
    async send(command) {
      if (command instanceof QueryCommand) {
        assert.equal(command.input.TableName, 'declines');
        // DynamoDB rejects an unaliased TTL even when the decline table is empty.
        assert.equal(command.input.FilterExpression, '#ttl > :now');
        assert.equal(command.input.ExpressionAttributeNames['#ttl'], 'ttl');
        assert.equal(command.input.ExpressionAttributeValues[':driverSub'], 'driver-sub');
        assert.ok(Number.isInteger(command.input.ExpressionAttributeValues[':now']));
        return { Items: [{ orderId: 'declined-order' }] };
      }
      assert.ok(command instanceof ScanCommand);
      return { Items: ['declined-order', 'available-order'].map(id => ({
        id, originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING', carId: null, type: 'Go Select', paymentProvider: 'CASH',
        createdAt: '2026-09-04T18:00:00.000Z',
      })) };
    },
  };
  const repository = await createDynamoRepository(backendConfig, client, sdk);

  const result = await repository.listOffers('driver-sub', { lat: 21.5, lng: -104.9, limit: 25, vehicleTier: 'Go Select' });

  assert.deepEqual(result.items.map(item => item.id), ['available-order']);
});

test('canonical Car fallback excludes assigned vehicles from public nearby results', async () => {
  let scanInput;
  const client = {
    async send(command) {
      assert.ok(command instanceof ScanCommand);
      scanInput = command.input;
      return {
        Items: [
          { id: 'free', isActive: true, orderID: null, latitude: 21.5, longitude: -104.9 },
          { id: 'busy', isActive: true, orderID: 'order-1', latitude: 21.5, longitude: -104.9 },
        ],
      };
    },
  };
  const repository = await createDynamoRepository(config(), client, sdk);

  const cars = await repository.listActiveCars({ latitude: 21.5, longitude: -104.9, radiusKm: 5, limit: 10 });

  assert.deepEqual(cars.map(car => car.id), ['free']);
  assert.match(scanInput.FilterExpression, /attribute_not_exists\(#orderId\)/);
  assert.equal(scanInput.ExpressionAttributeNames['#orderId'], 'orderID');
});

test('session repository writes replacement claims and conditionally touches and releases them', async () => {
  const calls = [];
  const client = {
    async send(command) {
      calls.push(command);
      if (command instanceof UpdateCommand && command.input.ReturnValues === 'ALL_NEW') {
        return { Attributes: { driverSub: 'driver-sub', sessionId: 'device-b', lastSeenAt: 'later' } };
      }
      return {};
    },
  };
  const repository = await createDynamoRepository(config(), client, sdk);

  await repository.claimDriverSession('driver-sub', {
    sessionId: 'device-b', sessionTokenHash: 'hashed-secret', startedAt: 'now', lastSeenAt: 'now',
  });
  const touched = await repository.touchDriverSession(
    'driver-sub',
    { sessionId: 'device-b', sessionTokenHash: 'hashed-secret' },
    { lastSeenAt: 'later' },
  );
  const released = await repository.releaseDriverSession(
    'driver-sub',
    { sessionId: 'device-b', sessionTokenHash: 'hashed-secret' },
  );

  const claim = calls.find(command => command instanceof PutCommand);
  const updates = calls.filter(command => command instanceof UpdateCommand);
  assert.equal(claim.input.Item.sessionToken, undefined);
  assert.equal(claim.input.Item.sessionTokenHash, 'hashed-secret');
  assert.match(updates[0].input.ConditionExpression, /#sessionId = :sessionId AND #tokenHash = :tokenHash/);
  assert.match(updates[1].input.ConditionExpression, /#sessionId = :sessionId AND #tokenHash = :tokenHash/);
  assert.equal(touched.sessionId, 'device-b');
  assert.equal(released, true);
});

test('Stripe account synchronization is ownership and account bound', async () => {
  let updateInput;
  const client = { async send(command) {
    assert.ok(command instanceof UpdateCommand);
    updateInput = command.input;
    return { Attributes: { id: 'provider-1', userId: 'driver-sub', stripeAccountStatus: 'ACTIVE' } };
  } };
  const repository = await createDynamoRepository(config(), client, sdk);

  const result = await repository.syncStripeAccount('provider-1', 'driver-sub', {
    accountId: 'acct_driver', status: 'ACTIVE', chargesEnabled: true, payoutsEnabled: true,
    detailsSubmitted: true, requirements: [], disabledReason: null, currentDeadline: null,
    bankLast4: '6789', bankName: 'Banco Sandbox',
    refreshedAt: '2026-09-04T07:00:00.000Z',
  });

  assert.equal(result.stripeAccountStatus, 'ACTIVE');
  assert.match(updateInput.ConditionExpression, /#userId = :driverSub AND stripeAccountId = :accountId/);
  assert.equal(updateInput.ExpressionAttributeValues[':accountId'], 'acct_driver');
  assert.equal(updateInput.ExpressionAttributeValues[':payoutsEnabled'], true);
  assert.equal(updateInput.ExpressionAttributeValues[':completedAt'], '2026-09-04T07:00:00.000Z');
});

test('Connect account webhook is deduplicated with Provider update and audit in one transaction', async () => {
  let transaction;
  const client = { async send(command) {
    assert.ok(command instanceof TransactWriteCommand);
    transaction = command.input;
    return {};
  } };
  const repository = await createDynamoRepository(config(), client, sdk);
  const result = await repository.applyStripeAccountWebhook({
    provider: { id: 'provider-1', userId: 'driver-sub', stripeAccountId: 'acct_driver' },
    account: {
      accountId: 'acct_driver', status: 'ACTIVE', chargesEnabled: true, payoutsEnabled: true,
      detailsSubmitted: true, requirements: [], disabledReason: null, currentDeadline: null,
      bankLast4: '6789', bankName: 'Banco Sandbox', refreshedAt: '2026-09-04T08:00:00.000Z',
    },
    event: {
      id: 'evt_account_1', type: 'account.updated', livemode: false, created: 1_800_000_000,
      payloadSha256: 'a'.repeat(64), receivedAt: '2026-09-04T08:00:00.000Z',
    },
  });

  assert.equal(result.replayed, false);
  assert.equal(transaction.TransactItems.length, 3);
  const [dedupe, providerUpdate, audit] = transaction.TransactItems;
  assert.equal(dedupe.Put.Item.scopeKey, 'STRIPE_WEBHOOK#test#evt_account_1');
  assert.equal(dedupe.Put.Item.payloadSha256, 'a'.repeat(64));
  assert.match(providerUpdate.Update.ConditionExpression, /#userId = :driverSub AND stripeAccountId = :accountId/);
  assert.equal(providerUpdate.Update.ExpressionAttributeValues[':payoutsEnabled'], true);
  assert.equal(audit.Put.Item.actorRole, 'SYSTEM');
  assert.equal(JSON.stringify(transaction).includes('rawBody'), false);
});

test('financial reconciliation scans captures, refunds, and disputes with their evidence fields', async () => {
  let scanInput;
  const client = { async send(command) {
    assert.ok(command instanceof ScanCommand);
    scanInput = command.input;
    return { Items: [], LastEvaluatedKey: { id: 'next-order' } };
  } };
  const repository = await createDynamoRepository(config(), client, sdk);

  const cutoverAt = '2026-09-04T18:00:00.000Z';
  const result = await repository.listFinancialProjectionCandidates({ lat: 21.5, lng: -104.9, limit: 25, cutoverAt });

  assert.match(scanInput.FilterExpression, /#createdAt >= :cutoverAt/);
  assert.equal(scanInput.ExpressionAttributeValues[':cutoverAt'], cutoverAt);
  assert.match(scanInput.FilterExpression, /:refunded/);
  assert.match(scanInput.FilterExpression, /:partiallyRefunded/);
  assert.match(scanInput.FilterExpression, /:disputeOpen/);
  assert.match(scanInput.FilterExpression, /:disputeWon/);
  assert.match(scanInput.ProjectionExpression, /refundAmountCents/);
  assert.match(scanInput.ProjectionExpression, /disputeLostAmountCents/);
  assert.equal(result.nextToken.length > 0, true);
});

test('weekly payout reservation debits balance and records payout, movement, and audit atomically', async () => {
  let transaction;
  const client = { async send(command) {
    assert.ok(command instanceof TransactWriteCommand);
    transaction = command.input;
    return {};
  } };
  const repository = await createDynamoRepository(config(), client, sdk);

  const result = await repository.reserveWeeklyPayout({
    payoutId: 'WEEKLY#2026-09-07#driver-sub',
    provider: { id: 'provider-1', userId: 'driver-sub', stripeAccountId: 'acct_driver', stripeExternalAccountLast4: '7897' },
    balance: { providerUserId: 'driver-sub', availableCents: 8800 },
    amountCents: 8800,
    currency: 'MXN',
    scheduledAt: '2026-09-07T15:00:00.000Z',
  });

  assert.equal(result.status, 'PENDING');
  assert.equal(transaction.TransactItems.length, 5);
  assert.equal(transaction.TransactItems[0].ConditionCheck.TableName, 'providers');
  assert.match(transaction.TransactItems[0].ConditionCheck.ConditionExpression, /stripePayoutsEnabled = :true/);
  assert.equal(transaction.TransactItems[1].Put.TableName, 'payouts');
  assert.equal(transaction.TransactItems[1].Put.Item.destinationLast4, '7897');
  assert.equal(transaction.TransactItems[2].Put.TableName, 'balance-movements');
  assert.equal(transaction.TransactItems[3].Update.TableName, 'balances');
  assert.equal(transaction.TransactItems[3].Update.ExpressionAttributeValues[':negativeAmount'], -8800);
  assert.match(transaction.TransactItems[3].Update.UpdateExpression, /#reserved = if_not_exists/);
  assert.match(transaction.TransactItems[3].Update.ConditionExpression, /#available >= :amount/);
  assert.match(transaction.TransactItems[3].Update.ConditionExpression, /#cashDue/);
  assert.equal(transaction.TransactItems[3].Update.ExpressionAttributeValues[':expectedCashDue'], 0);
  assert.equal(transaction.TransactItems[4].Put.TableName, 'audits');
});

test('a later credit cannot change an already reserved weekly Stripe amount', async () => {
  const client = { async send(command) {
    if (command instanceof TransactWriteCommand) {
      throw Object.assign(new Error('reservation exists'), { name: 'TransactionCanceledException' });
    }
    assert.ok(command instanceof GetCommand);
    return { Item: {
      id: 'WEEKLY#2026-09-07#driver-sub', providerUserId: 'driver-sub',
      destinationAccountId: 'acct_driver', amountCents: 8800, currency: 'MXN', originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING',
    } };
  } };
  const repository = await createDynamoRepository(config(), client, sdk);

  const replay = await repository.reserveWeeklyPayout({
    payoutId: 'WEEKLY#2026-09-07#driver-sub',
    provider: { id: 'provider-1', userId: 'driver-sub', stripeAccountId: 'acct_driver' },
    balance: { providerUserId: 'driver-sub', availableCents: 1200 },
    amountCents: 1200,
    currency: 'MXN',
    scheduledAt: '2026-09-07T16:00:00.000Z',
  });

  assert.equal(replay.replayed, true);
  assert.equal(replay.amountCents, 8800);
});

test('cash commission offset preserves net wallet value in one conditional transaction', async () => {
  let transaction;
  const client = { async send(command) {
    assert.ok(command instanceof TransactWriteCommand);
    transaction = command.input;
    return {};
  } };
  const repository = await createDynamoRepository(config(), client, sdk);
  const result = await repository.settleCashCommission({
    driverSub: 'driver-sub', amountCents: 2000,
    balanceUpdatedAt: '2026-09-07T14:00:00.000Z',
    settlementId: 'CASH_OFFSET#driver-sub#2026-09-07T14:00:00.000Z',
    occurredAt: '2026-09-07T15:00:00.000Z',
  });

  assert.equal(result.replayed, false);
  assert.equal(transaction.TransactItems.length, 3);
  const balanceUpdate = transaction.TransactItems[1].Update;
  assert.match(balanceUpdate.UpdateExpression, /#available :negativeAmount, #cashDue :negativeAmount/);
  assert.equal(balanceUpdate.ExpressionAttributeValues[':negativeAmount'], -2000);
  assert.match(balanceUpdate.ConditionExpression, /#updatedAt = :expectedUpdatedAt/);
});

test('weekly payout transfer marking accepts only the matching pending reservation', async () => {
  let transaction;
  const client = { async send(command) {
    if (command instanceof GetCommand) {
      return { Item: {
        id: 'payout-1', providerUserId: 'driver-sub', destinationAccountId: 'acct_driver',
        amountCents: 8800, currency: 'MXN', originLatitude: 21.5, originLongitude: -104.9, status: 'PENDING',
      } };
    }
    assert.ok(command instanceof TransactWriteCommand);
    transaction = command.input;
    return {};
  } };
  const repository = await createDynamoRepository(config(), client, sdk);
  const result = await repository.markPayoutTransferred('payout-1', 'tr_1', '2026-09-07T15:01:00.000Z');

  assert.equal(result.transferId, 'tr_1');
  assert.equal(transaction.TransactItems.length, 3);
  const payoutUpdate = transaction.TransactItems[0].Update;
  const balanceUpdate = transaction.TransactItems[1].Update;
  assert.match(payoutUpdate.ConditionExpression, /#status = :pending/);
  assert.match(payoutUpdate.ConditionExpression, /attribute_not_exists\(transferId\)/);
  assert.equal(payoutUpdate.ExpressionAttributeValues[':inTransit'], 'IN_TRANSIT');
  assert.equal(balanceUpdate.TableName, 'balances');
  assert.match(balanceUpdate.ConditionExpression, /#reserved >= :amount/);
  assert.equal(balanceUpdate.ExpressionAttributeValues[':negativeAmount'], -8800);
  assert.equal(transaction.TransactItems[2].Put.TableName, 'audits');
});

test('bank payout initiation is bound to the recorded Stripe transfer and audited', async () => {
  let transaction;
  const client = { async send(command) {
    if (command instanceof GetCommand) {
      return { Item: {
        id: 'payout-1', providerUserId: 'driver-sub', destinationAccountId: 'acct_driver',
        amountCents: 8800, currency: 'MXN', status: 'IN_TRANSIT', transferId: 'tr_1',
      } };
    }
    assert.ok(command instanceof TransactWriteCommand);
    transaction = command.input;
    return {};
  } };
  const repository = await createDynamoRepository(config(), client, sdk);
  const result = await repository.markPayoutInitiated(
    'payout-1', 'tr_1', 'po_1', '2026-09-07T15:02:00.000Z',
  );

  assert.equal(result.stripePayoutId, 'po_1');
  assert.equal(transaction.TransactItems.length, 2);
  const payoutUpdate = transaction.TransactItems[0].Update;
  assert.match(payoutUpdate.ConditionExpression, /transferId = :transferId/);
  assert.match(payoutUpdate.ConditionExpression, /attribute_not_exists\(stripePayoutId\)/);
  assert.equal(payoutUpdate.ExpressionAttributeValues[':stripePayoutId'], 'po_1');
  assert.equal(transaction.TransactItems[1].Put.Item.operation, 'WEEKLY_PAYOUT_BANK_INITIATED');
});

test('bank follow-up scans recorded and failed deposits instead of stopping at stripePayoutId', async () => {
  let request;
  const repository = await createDynamoRepository(config(), { async send(command) {
    request = command.input;
    return { Items: [] };
  } }, sdk);
  await repository.listPendingPayoutInitiations();
  assert.doesNotMatch(request.FilterExpression, /attribute_not_exists\(stripePayoutId\)/);
  assert.match(request.ProjectionExpression, /stripePayoutId/);
  assert.match(request.ProjectionExpression, /payoutAttempt/);
  assert.equal(request.ExpressionAttributeValues[':failed'], 'FAILED');
});

test('wallet reservation reconciliation is driver scoped and reads all pages consistently', async () => {
  let reads = 0;
  const repository = await createDynamoRepository(config(), { async send(command) {
    assert.ok(command instanceof ScanCommand);
    assert.equal(command.input.ConsistentRead, true);
    assert.equal(command.input.ExpressionAttributeValues[':driverSub'], 'driver-1');
    reads++;
    return reads === 1 ? { Items: [], LastEvaluatedKey: { id: 'cursor' } }
      : { Items: [{ id: 'reserved' }] };
  } }, sdk);
  assert.deepEqual(await repository.listUnrecordedPayoutTransfers('driver-1'), [{ id: 'reserved' }]);
  assert.equal(reads, 2);
});

test('concurrent bank retry reservations produce one attempt, one audit and no second balance debit', async () => {
  const payout = {
    id: 'weekly-1', providerUserId: 'driver-1', destinationAccountId: 'acct_driver', transferId: 'tr_original',
    stripePayoutId: 'po_failed', amountCents: 2888, currency: 'MXN', status: 'FAILED',
  };
  const bank = { payoutId: 'po_failed', status: 'failed', failureBalanceTransaction: 'txn_returned' };
  let stored = structuredClone(payout);
  let writes = 0;
  const repository = await createDynamoRepository(config(), { async send(command) {
    if (command instanceof GetCommand) return { Item: structuredClone(stored) };
    assert.ok(command instanceof TransactWriteCommand);
    const [update, audit] = command.input.TransactItems;
    assert.equal(command.input.TransactItems.length, 2);
    assert.equal(update.Update.TableName, 'payouts');
    assert.equal(audit.Put.TableName, 'audits');
    assert.match(update.Update.ConditionExpression, /failureBalanceTransaction = :return/);
    assert.match(update.Update.ConditionExpression, /stripePayoutId = :previous/);
    assert.match(update.Update.ConditionExpression, /payoutAttempt = :attempt/);
    if (stored.stripePayoutId !== 'po_failed') throw Object.assign(new Error('already reserved'), { name: 'TransactionCanceledException' });
    stored = { ...stored, previousStripePayoutId: 'po_failed', payoutAttempt: 1, status: 'IN_TRANSIT', retryRunDate: '2026-11-09' };
    delete stored.stripePayoutId;
    writes++;
    return {};
  } }, sdk);
  const retry = () => repository.prepareBankPayoutRetry(payout, bank, '2026-11-09', '2026-11-09T09:00:00Z', { bankAccountId: 'ba_corrected' });
  const results = await Promise.all([retry(), retry()]);
  assert.equal(writes, 1);
  assert.ok(results.every(result => result.payoutAttempt === 1 && result.transferId === 'tr_original'));
  assert.ok(results.every(result => !result.stripePayoutId));
});

test('an old bank attempt cannot attach its payout id after a replacement has been reserved', async () => {
  let writes = 0;
  const repository = await createDynamoRepository(config(), { async send(command) {
    if (command instanceof GetCommand) return { Item: {
      id: 'weekly-1', status: 'IN_TRANSIT', transferId: 'tr_original', payoutAttempt: 1,
    } };
    writes++;
    return {};
  } }, sdk);
  await assert.rejects(repository.markPayoutInitiated('weekly-1', 'tr_original', 'po_old', '2026-11-09T09:00:00Z', 0),
    { code: 'PAYOUT_INITIATION_CONFLICT' });
  assert.equal(writes, 0);
});

test('bank outcome observations bind the payout, attempt, identity and amount and do not roll terminal states backwards', async () => {
  const payout = { id: 'weekly-1', providerUserId: 'driver-1', destinationAccountId: 'acct_driver',
    amountCents: 2888, currency: 'MXN', transferId: 'tr_original', stripePayoutId: 'po_1', payoutAttempt: 1 };
  const repository = await createDynamoRepository(config(), { async send(command) {
    assert.ok(command instanceof UpdateCommand);
    assert.match(command.input.ConditionExpression, /providerUserId = :driverSub/);
    assert.match(command.input.ConditionExpression, /stripePayoutId = :stripeId/);
    assert.match(command.input.ConditionExpression, /payoutAttempt = :attempt/);
    assert.match(command.input.ConditionExpression, /#status = :status/);
    throw Object.assign(new Error('already failed'), { name: 'ConditionalCheckFailedException' });
  } }, sdk);
  await assert.rejects(repository.observeBankPayout(payout, {
    payoutId: 'po_1', amountCents: 2888, currency: 'MXN', status: 'pending',
  }, '2026-11-09T09:00:00Z'), { code: 'PAYOUT_OBSERVATION_CONFLICT' });
});

test('scheduled cancellation scan is bounded, filtered, and cursor based', async () => {
  let scanInput;
  const client = { async send(command) {
    assert.ok(command instanceof ScanCommand);
    scanInput = command.input;
    return {
      Items: [
        { id: 'cancelled-1', status: 'CANCELLED', carId: 'car-1' },
        { id: 'cancelled-without-car', status: 'CANCELLED', carId: null },
      ],
      LastEvaluatedKey: { id: 'cursor-after' },
    };
  } };
  const repository = await createDynamoRepository(config(), client, sdk);

  const page = await repository.listCancelledOrders({
    limit: 10,
    nextToken: Buffer.from(JSON.stringify({ id: 'cursor-before' })).toString('base64url'),
  });

  assert.deepEqual(page.items.map(order => order.id), ['cancelled-1']);
  assert.deepEqual(JSON.parse(Buffer.from(page.nextToken, 'base64url').toString('utf8')), { id: 'cursor-after' });
  assert.equal(scanInput.Limit, 10);
  assert.deepEqual(scanInput.ExclusiveStartKey, { id: 'cursor-before' });
  assert.match(scanInput.FilterExpression, /#status = :cancelled/);
  assert.match(scanInput.FilterExpression, /attribute_exists\(#carId\)/);
});

test('message history scan filters and projects before returning data', async () => {
  let scanInput;
  const client = { async send(command) {
    assert.ok(command instanceof ScanCommand);
    scanInput = command.input;
    return {
      Items: [
        { id: 'm-1', orderId: 'order-1', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'foreign', orderId: 'other-order', createdAt: '2025-01-01T00:00:00.000Z' },
      ],
      LastEvaluatedKey: { id: 'cursor' },
    };
  } };
  const repository = await createDynamoRepository(config(), client, sdk);
  const page = await repository.listMessages('order-1', { lat: 21.5, lng: -104.9, limit: 20 });

  assert.deepEqual(page.items.map(item => item.id), ['m-1']);
  assert.equal(scanInput.FilterExpression, '#orderId = :orderId');
  assert.ok(scanInput.ProjectionExpression.includes('#content'));
  assert.equal(scanInput.ExpressionAttributeValues[':orderId'], 'order-1');
});

test('cancellation sweep cursor is stored only in the internal idempotency table', async () => {
  const calls = [];
  const client = { async send(command) {
    calls.push(command);
    if (command instanceof GetCommand) return { Item: { nextToken: 'cursor-before' } };
    return {};
  } };
  const repository = await createDynamoRepository(config(), client, sdk);

  assert.equal(await repository.getCancellationSweepCursor(), 'cursor-before');
  await repository.setCancellationSweepCursor('cursor-after', '2026-01-03T00:00:00.000Z');

  const get = calls.find(command => command instanceof GetCommand);
  const put = calls.find(command => command instanceof PutCommand);
  assert.equal(get.input.TableName, 'idempotency');
  assert.equal(put.input.TableName, 'idempotency');
  assert.equal(put.input.Item.nextToken, 'cursor-after');
});

test('radius filtering scans past distant pickups and fails closed on missing GPS', async () => {
  let reads = 0;
  const repository = await createDynamoRepository(config(), { async send() {
    reads += 1;
    return reads === 1
      ? { Items: [{ id: 'far', createdAt: '2026-09-05T06:00:00.000Z', status: 'PENDING', paymentProvider: 'CASH', originLatitude: 22, originLongitude: -104.9 }], LastEvaluatedKey: { id: 'far' } }
      : { Items: [{ id: 'near', createdAt: '2026-09-05T06:00:00.000Z', status: 'PENDING', paymentProvider: 'CASH', originLatitude: 21.5, originLongitude: -104.9 }] };
  } }, sdk);
  const result = await repository.listOffers('driver', { lat: 21.5, lng: -104.9, limit: 1 });
  assert.deepEqual(result.items.map(item => item.id), ['near']);
  assert.equal(reads, 2);
  assert.deepEqual((await repository.listOffers('driver', { limit: 1 })).items, []);
});
