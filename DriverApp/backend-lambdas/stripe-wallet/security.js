'use strict';

const crypto = require('crypto');

const STRIPE_WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

const getNonEmptyString = (value) =>
    typeof value === 'string' && value.trim() ? value.trim() : null;

/**
 * API Gateway has already verified a Cognito JWT before it adds these claims.
 * Never trust a JWT body decoded from an arbitrary Authorization header here.
 */
const getDriverInfoFromAuthorizer = (event) => {
    const claims = event?.requestContext?.authorizer?.jwt?.claims
        || event?.requestContext?.authorizer?.claims;
    const sub = getNonEmptyString(claims?.sub);

    if (!sub) return null;

    return {
        sub,
        email: getNonEmptyString(claims.email),
        name: getNonEmptyString(claims.name) || getNonEmptyString(claims.preferred_username),
    };
};

const parseStripeSignature = (signatureHeader) => {
    if (typeof signatureHeader !== 'string' || !signatureHeader.trim()) return null;

    const values = signatureHeader.split(',').reduce((acc, part) => {
        const separatorIndex = part.indexOf('=');
        if (separatorIndex < 1) return acc;

        const key = part.slice(0, separatorIndex).trim();
        const value = part.slice(separatorIndex + 1).trim();
        if (!key || !value) return acc;

        if (!acc[key]) acc[key] = [];
        acc[key].push(value);
        return acc;
    }, {});

    const timestamp = Number(values.t?.[0]);
    const signatures = values.v1 || [];
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || signatures.length === 0) return null;

    return { timestamp, signatures };
};

const timingSafeHexEqual = (received, expected) => {
    if (!/^[a-f0-9]+$/i.test(received) || received.length !== expected.length) return false;

    try {
        return crypto.timingSafeEqual(Buffer.from(received, 'hex'), Buffer.from(expected, 'hex'));
    } catch {
        return false;
    }
};

const verifyStripeWebhookSignature = (
    rawBody,
    signatureHeader,
    webhookSecret,
    nowSeconds = Math.floor(Date.now() / 1000),
    toleranceSeconds = STRIPE_WEBHOOK_TOLERANCE_SECONDS,
) => {
    if (!getNonEmptyString(rawBody) || !getNonEmptyString(webhookSecret)) return false;

    const parsed = parseStripeSignature(signatureHeader);
    if (!parsed || Math.abs(nowSeconds - parsed.timestamp) > toleranceSeconds) return false;

    const expected = crypto
        .createHmac('sha256', webhookSecret)
        .update(`${parsed.timestamp}.${rawBody}`, 'utf8')
        .digest('hex');

    // Stripe can include more than one v1 signature while a signing secret rotates.
    return parsed.signatures.some((signature) => timingSafeHexEqual(signature, expected));
};

module.exports = {
    STRIPE_WEBHOOK_TOLERANCE_SECONDS,
    getDriverInfoFromAuthorizer,
    verifyStripeWebhookSignature,
};
