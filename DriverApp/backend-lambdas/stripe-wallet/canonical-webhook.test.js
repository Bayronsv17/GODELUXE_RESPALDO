'use strict';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const vm = require('node:vm');
const fs = require('node:fs');
const { createCanonicalWebhook, createCanonicalOrderRepository } = require('./canonical-webhook');

const secret = 'whsec_test_fixture', timestamp = 1800000000;
const base = { id: 'order_fixture', status: 'COMPLETED', createdAt: '2026-09-09T07:54:53.039Z',
    updatedAt: '2026-09-09T07:55:17.836Z', carId: 'driver_fixture', paymentIntentId: 'pi_fixture',
    paymentProvider: 'STRIPE', paymentStatus: 'CAPTURED', currency: 'MXN', amountCapturedCents: 8100,
    platformFeeAmountCents: 972, providerEarningsAmountCents: 7128 };
const receipt = { id: 'pi_fixture', status: 'succeeded', currency: 'mxn', amount_received: 8100,
    livemode: false, metadata: { orderId: base.id } };
const eventPayload = (type = 'payment_intent.succeeded', changes = {}) => ({
    id: 'evt_fixture', type, livemode: false, data: { object: type === 'charge.succeeded'
        ? { id: 'ch_fixture', payment_intent: 'pi_fixture' } : receipt }, ...changes,
});
const sign = (payload, { base64 = false, time = timestamp, key = secret } = {}) => {
    const raw = JSON.stringify(payload);
    const signature = crypto.createHmac('sha256', key).update(`${time}.${raw}`).digest('hex');
    return { body: base64 ? Buffer.from(raw).toString('base64') : raw, isBase64Encoded: base64,
        headers: { 'Stripe-Signature': `t=${time},v1=${signature}` } };
};
const fixture = (initial = base, intent = receipt, options = {}) => {
    let order = initial && { ...initial }, writes = 0, reads = 0, calls = 0;
    const repository = {
        readOrder: async () => { reads++; return order && { ...order }; },
        updateOrder: async (previous, input) => {
            writes++;
            if (options.beforeWrite) await options.beforeWrite();
            if (JSON.stringify(previous) !== JSON.stringify(order)) throw Error('ConditionalCheckFailedException');
            order = { ...order, ...input };
        },
    };
    const handler = createCanonicalWebhook({ repository,
        getPaymentIntent: async () => { calls++; if (intent instanceof Error) throw intent; return intent; },
        config: { tableName: 'Order-current', legacyTableName: 'Order-old', expectedLivemode: 'false', ...options.config },
        nowSeconds: () => timestamp, log: () => {},
    });
    return { handler, run: (payload = eventPayload()) => handler(sign(payload), secret),
        counts: () => ({ writes, reads, calls }), order: () => order,
        replace: value => { order = value; } };
};
beforeEach(() => { process.env.TRIP_SETTLEMENT_CUTOVER_AT = '2026-09-05T20:00:00.000Z'; });

test('the observed 81 MXN captured trip is acknowledged without writing or crediting again', async () => {
    const f = fixture();
    for (const type of ['payment_intent.succeeded', 'charge.succeeded', 'payment_intent.amount_capturable_updated']) {
        const response = await f.run(eventPayload(type));
        assert.equal(response.statusCode, 200);
        assert.equal(JSON.parse(response.body).replayed, true);
    }
    assert.equal(f.counts().writes, 0);
    assert.deepEqual(f.order(), base);
});
test('a pending capture writes the canonical settlement once, including concurrent deliveries', async () => {
    const f = fixture({ ...base, paymentStatus: 'PENDING_CAPTURE', amountCapturedCents: undefined,
        platformFeeAmountCents: undefined, providerEarningsAmountCents: undefined });
    const results = await Promise.all([f.run(), f.run(eventPayload('charge.succeeded'))]);
    assert.ok(results.every(result => result.statusCode === 200));
    assert.equal(f.order().paymentStatus, 'CAPTURED');
    assert.equal(f.order().providerEarningsAmountCents, 7128);
    const prior = f.counts().writes;
    await f.run();
    assert.equal(f.counts().writes, prior);
    assert.ok(results.some(result => JSON.parse(result.body).replayed));
});
test('missing order cannot become a partial record and missing or conflicting linkage is retriable', async () => {
    for (const initial of [null, { id: base.id }, { ...base, paymentIntentId: 'pi_other' }, { ...base, paymentProvider: 'CASH' }]) {
        const f = fixture(initial);
        assert.equal((await f.run()).statusCode, 503);
        assert.equal(f.counts().writes, 0);
    }
});
test('invalid and stale signatures do not access Stripe or DynamoDB; base64 and rotation work', async () => {
    const f = fixture();
    for (const options of [{ time: timestamp - 301 }, { key: 'incorrect' }]) {
        assert.equal((await f.handler(sign(eventPayload(), options), secret)).statusCode, 400);
    }
    assert.deepEqual(f.counts(), { reads: 0, writes: 0, calls: 0 });
    const request = sign(eventPayload(), { base64: true });
    request.headers['Stripe-Signature'] += ',v1=abcd';
    assert.equal((await f.handler(request, secret)).statusCode, 200);
    assert.equal((await f.handler(request, '')).statusCode, 503);
});
test('mode, account, currency, metadata, amount and receipt mismatches never write', async () => {
    for (const change of [{ livemode: true }, { id: 'pi_other' }, { currency: 'usd' },
        { amount_received: 8200 }, { amount_received: -1 }, { amount_received: 1.5 }, { metadata: {} }]) {
        const f = fixture(base, { ...receipt, ...change });
        assert.equal((await f.run()).statusCode, 503);
        assert.equal(f.counts().writes, 0);
    }
    for (const change of [{ livemode: true }, { account: 'acct_connected' },
        { data: { object: { ...receipt, metadata: { orderId: 'another' } } } }]) {
        assert.equal((await fixture().run(eventPayload(undefined, change))).statusCode, 503);
    }
});
test('late events preserve refunded, disputed and cancelled orders', async () => {
    for (const change of [{ paymentStatus: 'REFUNDED' }, { paymentStatus: 'DISPUTE_LOST' }, { status: 'CANCELLED' }]) {
        const f = fixture({ ...base, ...change });
        assert.equal((await f.run()).statusCode, 200);
        assert.equal(f.counts().writes, 0);
    }
});
test('a concurrent refund is re-read and never overwritten', async () => {
    const f = fixture({ ...base, paymentStatus: 'PENDING_CAPTURE' }, receipt, {
        beforeWrite: async () => f.replace({ ...base, paymentStatus: 'REFUNDED' }),
    });
    assert.equal((await f.run()).statusCode, 200);
    assert.equal(f.order().paymentStatus, 'REFUNDED');
});
test('an authorization is not credited, unsupported events remain explicitly ignored', async () => {
    const f = fixture(base, { ...receipt, status: 'requires_capture', amount_received: 0 });
    assert.equal(JSON.parse((await f.run()).body).reason, 'NOT_CAPTURED');
    assert.equal(f.counts().writes, 0);
    const ignored = fixture();
    assert.equal(JSON.parse((await ignored.run(eventPayload('account.updated'))).body).ignored, 'account.updated');
    assert.equal(ignored.counts().calls, 0);
});
test('missing configuration and unavailable dependencies fail without claiming success or leaking secrets', async () => {
    for (const config of [{ tableName: undefined }, { tableName: 'Order-old' }, { expectedLivemode: undefined }]) {
        assert.equal((await fixture(base, receipt, { config }).run()).statusCode, 503);
    }
    delete process.env.TRIP_SETTLEMENT_CUTOVER_AT;
    assert.equal((await fixture().run()).statusCode, 503);
    const failed = await fixture(base, Error('secret-client-response')).run();
    assert.equal(failed.statusCode, 503);
    assert.doesNotMatch(failed.body, /secret-client-response/);
});
test('Dynamo adapter reads consistently and guards existing record plus financial snapshot', async () => {
    const commands = [];
    class Command { constructor(input) { this.input = input; } }
    const repo = createCanonicalOrderRepository({ client: { send: async command => {
        commands.push(command.input); return { Item: base };
    } }, GetCommand: Command, UpdateCommand: Command, tableName: 'Order-current' });
    await repo.readOrder(base.id);
    await repo.updateOrder(base, base);
    assert.equal(commands[0].ConsistentRead, true);
    const update = commands[1];
    assert.equal(update.TableName, 'Order-current');
    assert.match(update.ConditionExpression, /attribute_exists\(#id\)/);
    assert.ok(Object.values(update.ExpressionAttributeNames).includes('refundStatus'));
    assert.ok(Object.values(update.ExpressionAttributeNames).includes('amountCapturedCents'));
    assert.equal(update.Key.id, base.id);
    assert.match(update.UpdateExpression, /^SET /);
});
test('deployed index routes the signed request through canonical adapter and leaves legacy tables untouched', async () => {
    const commands = [];
    class Command { constructor(input) { this.input = input; } }
    const env = { ...process.env, STRIPE_SECRET_KEY: 'fixture-only', STRIPE_WEBHOOK_SECRET: secret,
        STRIPE_EXPECTED_LIVEMODE: 'false', CANONICAL_ORDER_TABLE_NAME: 'Order-current' };
    for (const name of ['PROVIDER', 'ORDER', 'CAR', 'DRIVERBALANCE', 'DRIVERBALANCEMOVEMENT', 'PAYOUT']) {
        env[`API_GODELUXE_${name}TABLE_NAME`] = name + '-old';
    }
    const realCreate = createCanonicalWebhook;
    const sandbox = { exports: {}, process: { env }, Buffer, URL, URLSearchParams, console,
        require: name => {
            if (name === '@aws-sdk/client-dynamodb') return { DynamoDBClient: class {} };
            if (name === '@aws-sdk/lib-dynamodb') return new Proxy({ DynamoDBDocumentClient: { from: () => ({
                send: async command => { commands.push(command.input); return { Item: base }; },
            }) } }, { get: (target, key) => target[key] || Command });
            if (name === './canonical-webhook') return { createCanonicalOrderRepository,
                createCanonicalWebhook: options => realCreate({ ...options, getPaymentIntent: async () => receipt,
                    nowSeconds: () => timestamp, log: () => {} }) };
            return require(name);
        },
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('./index.js'), 'utf8'), sandbox);
    const result = await sandbox.exports.handler({ ...sign(eventPayload()), rawPath: '/wallet/stripe-webhook',
        requestContext: { http: { method: 'POST' } } });
    assert.equal(result.statusCode, 200);
    assert.ok(commands.length > 0);
    assert.ok(commands.every(command => command.TableName === 'Order-current' && !command.UpdateExpression));
});
