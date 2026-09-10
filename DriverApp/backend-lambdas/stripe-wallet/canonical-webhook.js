'use strict';

const { verifyStripeWebhookSignature } = require('./security');
const { persistCapturedTripWithRepository } = require('./captured-trip-settlement.cjs');

// This URL reconciles captures only. Refunds, disputes and Connect events keep
// their existing destinations. It never writes a wallet balance or calls transfers.
const captureEvents = new Set([
    'payment_intent.succeeded', 'payment_intent.amount_capturable_updated',
    'payment_intent.canceled', 'payment_intent.payment_failed', 'charge.succeeded',
]);
const response = (statusCode, body) => ({
    statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const fail = code => { throw new Error(code); };

function createCanonicalWebhook({ repository, getPaymentIntent, config, nowSeconds, log = console.error }) {
    return async (event, webhookSecret) => {
        let eventId;
        try {
            if (!webhookSecret) return response(503, { error: 'WEBHOOK_SECRET_REQUIRED' });
            const rawBody = event.isBase64Encoded
                ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body || '';
            const signature = Object.entries(event.headers || {})
                .find(([key]) => key.toLowerCase() === 'stripe-signature')?.[1];
            if (!verifyStripeWebhookSignature(rawBody, signature, webhookSecret, nowSeconds?.())) {
                return response(400, { error: 'INVALID_STRIPE_SIGNATURE' });
            }
            let payload;
            try { payload = JSON.parse(rawBody); } catch { return response(400, { error: 'INVALID_EVENT' }); }
            if (!payload || typeof payload.id !== 'string' || !payload.id.startsWith('evt_')
                || typeof payload.type !== 'string') return response(400, { error: 'INVALID_EVENT' });
            eventId = payload.id;
            if (!['true', 'false'].includes(config.expectedLivemode)) fail('CANONICAL_CONFIG_REQUIRED');
            const livemode = config.expectedLivemode === 'true';
            if (payload.livemode !== livemode || payload.account) fail('STRIPE_ACCOUNT_OR_MODE_MISMATCH');
            if (!captureEvents.has(payload.type)) return response(200, { received: true, ignored: payload.type });
            if (!config.tableName || config.tableName === config.legacyTableName) fail('CANONICAL_CONFIG_REQUIRED');
            const object = payload.data?.object;
            const intentId = payload.type === 'charge.succeeded'
                ? (typeof object?.payment_intent === 'string' ? object.payment_intent : object?.payment_intent?.id)
                : object?.id;
            if (typeof intentId !== 'string' || !intentId.startsWith('pi_')) fail('PAYMENT_INTENT_REQUIRED');
            // Re-fetch current state: late authorization/charge events cannot undo a capture.
            const intent = await getPaymentIntent(intentId);
            if (intent?.id !== intentId || intent.livemode !== livemode) fail('STRIPE_RECEIPT_MISMATCH');
            const orderId = intent.metadata?.orderId;
            if (typeof orderId !== 'string' || !orderId.trim()) fail('ORDER_ID_REQUIRED');
            if (object.metadata?.orderId && object.metadata.orderId !== orderId) fail('ORDER_ID_MISMATCH');
            const readOrder = async id => {
                const order = await repository.readOrder(id);
                if (!order || order.id !== id) fail('TRIP_SETTLEMENT_ORDER_MISSING');
                if (order.paymentIntentId !== intentId || !['STRIPE', 'CARD'].includes(order.paymentProvider)) {
                    fail('TRIP_SETTLEMENT_PAYMENT_MISMATCH');
                }
                if (order.currency !== 'MXN' || intent.currency?.toUpperCase() !== 'MXN') fail('TRIP_SETTLEMENT_CURRENCY_MISMATCH');
                return order;
            };
            await readOrder(orderId);
            if (intent.status !== 'succeeded') {
                return response(200, { received: true, orderId, paymentIntentId: intentId, settled: false, reason: 'NOT_CAPTURED' });
            }
            const result = await persistCapturedTripWithRepository({
                orderId, intent, readOrder, updateOrder: repository.updateOrder,
            });
            return response(200, { received: true, orderId, paymentIntentId: intentId, ...result });
        } catch (error) {
            // Never return SDK responses, Stripe bodies, credentials or financial payloads.
            const code = /^(TRIP_SETTLEMENT_|CANONICAL_|STRIPE_|ORDER_ID_|PAYMENT_INTENT_)[A-Z_]+$/.test(error?.message)
                ? error.message : 'CANONICAL_WEBHOOK_FAILED';
            log(JSON.stringify({ code, eventId }));
            return response(503, { error: code });
        }
    };
}

function createCanonicalOrderRepository({ client, GetCommand, UpdateCommand, tableName, now = () => new Date().toISOString() }) {
    return {
        readOrder: async id => (await client.send(new GetCommand({
            TableName: tableName, Key: { id }, ConsistentRead: true,
        }))).Item || null,
        updateOrder: async (previous, input) => {
            // Compare the entire financial source snapshot, including fields that a
            // concurrent refund may change without changing updatedAt.
            const guarded = ['updatedAt', 'createdAt', 'status', 'paymentIntentId', 'paymentProvider', 'paymentStatus',
                'currency', 'carId', 'amountCapturedCents', 'platformFeeAmountCents', 'providerEarningsAmountCents',
                'paymentCapturedAt', 'refundStatus', 'refundAmountCents', 'disputeStatus', 'disputeLostAmountCents'];
            const names = { '#id': 'id' }, values = {};
            const conditions = ['attribute_exists(#id)'];
            guarded.forEach((field, index) => {
                const name = `#g${index}`, value = `:g${index}`;
                names[name] = field;
                if (previous[field] === undefined) conditions.push(`attribute_not_exists(${name})`);
                else { conditions.push(`${name} = ${value}`); values[value] = previous[field]; }
            });
            const fields = ['paymentStatus', 'amountCapturedCents', 'platformFeeAmountCents',
                'providerEarningsAmountCents', 'paymentCapturedAt', 'updatedAt'];
            const next = { ...input, updatedAt: now() };
            const sets = fields.map((field, index) => {
                names[`#s${index}`] = field; values[`:s${index}`] = next[field];
                return `#s${index} = :s${index}`;
            });
            await client.send(new UpdateCommand({
                TableName: tableName, Key: { id: previous.id }, UpdateExpression: `SET ${sets.join(', ')}`,
                ConditionExpression: conditions.join(' AND '), ExpressionAttributeNames: names, ExpressionAttributeValues: values,
            }));
        },
    };
}

module.exports = { createCanonicalWebhook, createCanonicalOrderRepository };
