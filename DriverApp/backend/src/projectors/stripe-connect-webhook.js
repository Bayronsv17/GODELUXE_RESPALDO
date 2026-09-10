import { createHash } from 'node:crypto';
import { createDynamoRepository } from '../adapters/dynamo-repository.js';
import { createStripeConnectAdapter } from '../adapters/stripe-connect.js';
import { createStripeWebhookSecretLoader } from '../adapters/stripe-webhook-secret.js';
import { loadConfig } from '../config.js';
import { verifyStripeWebhookSignature } from '../stripe/webhook-signature.js';

const response = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

const rawBodyFrom = event => {
  if (typeof event?.body !== 'string' || !event.body) return null;
  try {
    return event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  } catch {
    return null;
  }
};

const signatureHeaderFrom = headers => {
  if (!headers || typeof headers !== 'object') return null;
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === 'stripe-signature');
  return typeof entry?.[1] === 'string' ? entry[1] : null;
};

const validAccountEvent = event => Boolean(
  event
  && event.object === 'event'
  && typeof event.id === 'string'
  && event.id.startsWith('evt_')
  && event.type === 'account.updated'
  && typeof event.livemode === 'boolean'
  && typeof event.account === 'string'
  && event.account.startsWith('acct_')
  && event.data?.object?.id === event.account
  && event.data.object.object === 'account',
);

export function createStripeConnectWebhookHandler({
  config,
  repository,
  stripeConnect,
  loadWebhookSecret,
  clock = () => new Date(),
}) {
  return async event => {
    const rawBody = rawBodyFrom(event);
    const signatureHeader = signatureHeaderFrom(event?.headers);
    if (!rawBody || !signatureHeader) return response(400, { received: false, code: 'WEBHOOK_ENVELOPE_INVALID' });
    let secret;
    try {
      secret = await loadWebhookSecret();
    } catch {
      return response(503, { received: false, code: 'WEBHOOK_NOT_CONFIGURED' });
    }
    if (!verifyStripeWebhookSignature({
      rawBody,
      signatureHeader,
      secret,
      nowSeconds: Math.floor(clock().getTime() / 1000),
    })) {
      return response(400, { received: false, code: 'WEBHOOK_SIGNATURE_INVALID' });
    }
    let stripeEvent;
    try {
      stripeEvent = JSON.parse(rawBody);
    } catch {
      return response(400, { received: false, code: 'WEBHOOK_JSON_INVALID' });
    }
    if (stripeEvent?.type !== 'account.updated') {
      return response(200, { received: true, ignored: true, reason: 'EVENT_NOT_SUBSCRIBED' });
    }
    if (!validAccountEvent(stripeEvent)) {
      return response(400, { received: false, code: 'WEBHOOK_ACCOUNT_EVENT_INVALID' });
    }
    if (stripeEvent.livemode !== config.stripe.expectedLivemode) {
      return response(200, { received: true, ignored: true, reason: 'LIVEMODE_MISMATCH' });
    }
    const driverSub = stripeEvent.data.object.metadata?.driver_sub;
    if (typeof driverSub !== 'string' || !driverSub.trim()) {
      return response(500, { received: false, code: 'WEBHOOK_DRIVER_BINDING_MISSING' });
    }
    try {
      const provider = await repository.getProvider(driverSub.trim());
      if (!provider?.id
        || provider.userId !== driverSub.trim()
        || provider.stripeAccountId !== stripeEvent.account) {
        return response(500, { received: false, code: 'WEBHOOK_DRIVER_BINDING_CONFLICT' });
      }
      // Re-read the Account after signature verification. Stripe does not
      // guarantee webhook order, so event.data must never roll status back.
      const account = await stripeConnect.getAccount(stripeEvent.account);
      const receivedAt = clock().toISOString();
      const result = await repository.applyStripeAccountWebhook({
        provider,
        account: { ...account, refreshedAt: receivedAt },
        event: {
          id: stripeEvent.id,
          type: stripeEvent.type,
          livemode: stripeEvent.livemode,
          created: Number.isSafeInteger(stripeEvent.created) ? stripeEvent.created : null,
          payloadSha256: createHash('sha256').update(rawBody, 'utf8').digest('hex'),
          receivedAt,
        },
      });
      return response(200, { received: true, deduplicated: result.replayed === true });
    } catch {
      return response(500, { received: false, code: 'WEBHOOK_PROCESSING_FAILED' });
    }
  };
}

let handlerPromise;
async function buildHandler() {
  const config = loadConfig(process.env, { requireStripeWebhookConfig: true });
  const repository = await createDynamoRepository(config);
  const stripeConnect = createStripeConnectAdapter(config);
  if (!stripeConnect) throw new Error('Stripe Connect adapter is not configured');
  return createStripeConnectWebhookHandler({
    config,
    repository,
    stripeConnect,
    loadWebhookSecret: createStripeWebhookSecretLoader(config),
  });
}

export async function handler(event) {
  try {
    const resolved = await (handlerPromise ??= buildHandler().catch(error => {
      handlerPromise = undefined;
      throw error;
    }));
    return resolved(event);
  } catch {
    return response(503, { received: false, code: 'WEBHOOK_BOOTSTRAP_FAILED' });
  }
}
