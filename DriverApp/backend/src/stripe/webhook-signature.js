import { createHmac, timingSafeEqual } from 'node:crypto';

export const STRIPE_WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

const parseSignatureHeader = value => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const fields = value.split(',').reduce((result, field) => {
    const separator = field.indexOf('=');
    if (separator < 1) return result;
    const key = field.slice(0, separator).trim();
    const item = field.slice(separator + 1).trim();
    if (!key || !item) return result;
    (result[key] ??= []).push(item);
    return result;
  }, {});
  const timestamp = Number(fields.t?.[0]);
  const signatures = fields.v1 ?? [];
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || !signatures.length) return null;
  return { timestamp, signatures };
};

const safeHexEqual = (received, expected) => {
  if (typeof received !== 'string'
    || !/^[a-f0-9]{64}$/i.test(received)
    || received.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(received, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
};

export function verifyStripeWebhookSignature({
  rawBody,
  signatureHeader,
  secret,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = STRIPE_WEBHOOK_TOLERANCE_SECONDS,
}) {
  if (typeof rawBody !== 'string' || !rawBody || typeof secret !== 'string' || !secret) return false;
  const parsed = parseSignatureHeader(signatureHeader);
  if (!parsed || Math.abs(nowSeconds - parsed.timestamp) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret)
    .update(`${parsed.timestamp}.${rawBody}`, 'utf8')
    .digest('hex');
  return parsed.signatures.some(signature => safeHexEqual(signature, expected));
}
