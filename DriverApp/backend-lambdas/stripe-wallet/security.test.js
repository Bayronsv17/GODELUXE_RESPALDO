'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const {
    STRIPE_WEBHOOK_TOLERANCE_SECONDS,
    getDriverInfoFromAuthorizer,
    verifyStripeWebhookSignature,
} = require('./security');

const secret = 'whsec_sandbox_fixture';
const body = JSON.stringify({ id: 'evt_sandbox', type: 'payment_intent.succeeded' });
const timestamp = 1_700_000_000;
const signatureFor = (value = secret) => crypto
    .createHmac('sha256', value)
    .update(`${timestamp}.${body}`, 'utf8')
    .digest('hex');

test('webhook verification fails closed for an absent secret, malformed signature, or stale event', () => {
    assert.equal(verifyStripeWebhookSignature(body, `t=${timestamp},v1=${signatureFor()}`, '', timestamp), false);
    assert.equal(verifyStripeWebhookSignature(body, 'not-a-stripe-signature', secret, timestamp), false);
    assert.equal(
        verifyStripeWebhookSignature(
            body,
            `t=${timestamp},v1=${signatureFor()}`,
            secret,
            timestamp + STRIPE_WEBHOOK_TOLERANCE_SECONDS + 1,
        ),
        false,
    );
});

test('webhook verification accepts a valid signature even when it is the second rotation signature', () => {
    const oldSignature = signatureFor('whsec_old_sandbox_fixture');
    const currentSignature = signatureFor();
    assert.equal(
        verifyStripeWebhookSignature(body, `t=${timestamp},v1=${oldSignature},v1=${currentSignature}`, secret, timestamp),
        true,
    );
});

test('only trusted API Gateway authorizer claims identify a driver', () => {
    assert.deepEqual(
        getDriverInfoFromAuthorizer({
            requestContext: {
                authorizer: { jwt: { claims: { sub: 'driver-1', email: 'driver@example.com' } } },
            },
        }),
        { sub: 'driver-1', email: 'driver@example.com', name: null },
    );
    assert.equal(getDriverInfoFromAuthorizer({ headers: { authorization: 'Bearer forged.token.value' } }), null);
});
