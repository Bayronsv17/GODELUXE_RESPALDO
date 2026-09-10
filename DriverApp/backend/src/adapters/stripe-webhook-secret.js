import { unavailable } from '../errors.js';

let secretsSdkPromise;
const loadSecretsSdk = () => secretsSdkPromise ??= import('@aws-sdk/client-secrets-manager');
const SECRET_CACHE_TTL_MS = 5 * 60 * 1000;

const parseWebhookSecret = value => {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed.STRIPE_CONNECT_WEBHOOK_SECRET ?? parsed.STRIPE_WEBHOOK_SECRET ?? parsed.webhookSecret ?? null;
  } catch {
    return value;
  }
};

export function createStripeWebhookSecretLoader(config, injected = {}) {
  let client = injected.secretsClient;
  let cachedSecret;
  let secretCachedAt = 0;
  const now = injected.now ?? Date.now;
  return async () => {
    if (cachedSecret && now() - secretCachedAt < SECRET_CACHE_TTL_MS) return cachedSecret;
    if (!config.stripe.webhookSecretArn) {
      throw unavailable('STRIPE_WEBHOOK_NOT_CONFIGURED', 'Stripe Connect webhook secret is not configured');
    }
    const sdk = injected.secretsSdk ?? await loadSecretsSdk();
    client ??= new sdk.SecretsManagerClient({ region: config.region });
    const response = await client.send(new sdk.GetSecretValueCommand({ SecretId: config.stripe.webhookSecretArn }));
    const raw = response.SecretString ?? (response.SecretBinary ? Buffer.from(response.SecretBinary).toString('utf8') : null);
    cachedSecret = parseWebhookSecret(raw);
    if (typeof cachedSecret !== 'string' || !cachedSecret.startsWith('whsec_')) {
      throw unavailable('STRIPE_WEBHOOK_NOT_CONFIGURED', 'Stripe Connect webhook secret could not be loaded');
    }
    secretCachedAt = now();
    return cachedSecret;
  };
}
