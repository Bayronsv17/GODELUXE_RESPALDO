import {
  AMPLIFY_AUTH_IDENTITY_POOL_ID as _AMPLIFY_AUTH_IDENTITY_POOL_ID,
  AMPLIFY_AUTH_USER_POOL_CLIENT_ID as _AMPLIFY_AUTH_USER_POOL_CLIENT_ID,
  AMPLIFY_AUTH_USER_POOL_ID as _AMPLIFY_AUTH_USER_POOL_ID,
  AMPLIFY_DATA_URL as _AMPLIFY_DATA_URL,
  AMPLIFY_PROJECT_REGION as _AMPLIFY_PROJECT_REGION,
  AWS_S3_BUCKET as _AWS_S3_BUCKET,
  AWS_S3_BUCKET_REGION as _AWS_S3_BUCKET_REGION,
  CHAT_CRYPTO_SALT as _CHAT_CRYPTO_SALT,
  DEMAND_ZONES_URL as _DEMAND_ZONES_URL,
  DRIVER_API_URL as _DRIVER_API_URL,
  GOOGLE_MAPS_API_KEY as _GOOGLE_MAPS_API_KEY,
  REST_GEO_BASE_URL as _REST_GEO_BASE_URL,
  STRIPE_PUBLISHABLE_KEY as _STRIPE_PUBLISHABLE_KEY,
} from '@env';

type EnvSnapshot = Record<string, string | undefined>;

export type DriverConfigEnv = {
  GOOGLE_MAPS_API_KEY?: string;
  DRIVER_API_URL?: string;
  REST_GEO_BASE_URL?: string;
  DEMAND_ZONES_URL?: string;
  STRIPE_PUBLISHABLE_KEY?: string;
  AMPLIFY_PROJECT_REGION?: string;
  AMPLIFY_AUTH_USER_POOL_ID?: string;
  AMPLIFY_AUTH_USER_POOL_CLIENT_ID?: string;
  AMPLIFY_AUTH_IDENTITY_POOL_ID?: string;
  AMPLIFY_DATA_URL?: string;
  AWS_S3_BUCKET?: string;
  AWS_S3_BUCKET_REGION?: string;
  CHAT_CRYPTO_SALT?: string;
};

const isTest = (globalThis as any).process?.env?.NODE_ENV === 'test';

const trim = (value?: string): string => value?.trim() ?? '';

const firstDefined = (...values: Array<string | undefined>): string | undefined => {
  for (const value of values) {
    const trimmed = trim(value);
    if (trimmed) return trimmed;
  }
  return undefined;
};

const testPlaceholderFor = (name: string): string => {
  if (name === 'AMPLIFY_PROJECT_REGION' || name === 'AWS_S3_BUCKET_REGION') return 'us-east-1';
  if (name === 'AMPLIFY_AUTH_USER_POOL_ID') return 'us-east-1_test-pool';
  if (name === 'AMPLIFY_AUTH_IDENTITY_POOL_ID') return 'us-east-1:test-identity-pool';
  if (name === 'AMPLIFY_AUTH_USER_POOL_CLIENT_ID') return 'test-driver-client';
  if (name.includes('URL') || name.includes('ENDPOINT')) return 'http://127.0.0.1';
  if (name === 'STRIPE_PUBLISHABLE_KEY') return 'pk_test_placeholder';
  if (name === 'CHAT_CRYPTO_SALT') return 'test-chat-salt-shared-by-both-apps';
  return `test-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
};

const required = (
  name: string,
  env: EnvSnapshot,
  candidates: Array<string>,
  allowTestPlaceholders: boolean,
): string => {
  const resolved = firstDefined(...candidates.map(candidate => env[candidate]));
  if (resolved) return resolved;
  if (allowTestPlaceholders) return testPlaceholderFor(name);

  throw new Error(`[Config] ${name} is not defined. Copy .env.example to .env and set it before running the app.`);
};

const optional = (env: EnvSnapshot, ...candidates: Array<string>): string => firstDefined(...candidates.map(candidate => env[candidate])) ?? '';

const assertHttpsUrl = (name: string, value: string) => {
  try {
    new URL(value);
  } catch {
    throw new Error(`[Config] ${name} must be an absolute URL.`);
  }
  const isHttps = /^https:\/\/[^\s/]+(?:\/|$)/i.test(value);
  const loopbackTestUrl = isTest && /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(value);
  if (!isHttps && !loopbackTestUrl) {
    throw new Error(`[Config] ${name} must use HTTPS.`);
  }
};

export const redactConfigValue = (_value: string): string => '[redacted]';

export const buildConfigFromEnv = (
  env: DriverConfigEnv,
  { allowTestPlaceholders = false }: { allowTestPlaceholders?: boolean } = {},
) => {
  const snapshot: EnvSnapshot = env;

  const STRIPE_PUBLISHABLE_KEY = optional(snapshot, 'STRIPE_PUBLISHABLE_KEY');
  const CHAT_CRYPTO_SALT = required('CHAT_CRYPTO_SALT', snapshot, ['CHAT_CRYPTO_SALT'], allowTestPlaceholders);

  if (STRIPE_PUBLISHABLE_KEY && !/^pk_(test|live)_[A-Za-z0-9]+$/.test(STRIPE_PUBLISHABLE_KEY)) {
    throw new Error(
      `[Config] STRIPE_PUBLISHABLE_KEY has an invalid format. Received ${redactConfigValue(STRIPE_PUBLISHABLE_KEY)}. Expected a Stripe publishable key.`,
    );
  }
  if (CHAT_CRYPTO_SALT.length < 16 || /replace|your[_-]?secure|placeholder/i.test(CHAT_CRYPTO_SALT)) {
    throw new Error('[Config] CHAT_CRYPTO_SALT must be a shared non-placeholder value of at least 16 characters.');
  }

  const DRIVER_API_URL = required('DRIVER_API_URL', snapshot, ['DRIVER_API_URL'], allowTestPlaceholders);

  const AMPLIFY_AUTH_USER_POOL_ID = required('AMPLIFY_AUTH_USER_POOL_ID', snapshot, ['AMPLIFY_AUTH_USER_POOL_ID'], allowTestPlaceholders);

  const AMPLIFY_AUTH_USER_POOL_CLIENT_ID = required('AMPLIFY_AUTH_USER_POOL_CLIENT_ID', snapshot, ['AMPLIFY_AUTH_USER_POOL_CLIENT_ID'], allowTestPlaceholders);

  const AMPLIFY_AUTH_IDENTITY_POOL_ID = required('AMPLIFY_AUTH_IDENTITY_POOL_ID', snapshot, ['AMPLIFY_AUTH_IDENTITY_POOL_ID'], allowTestPlaceholders);

  const AMPLIFY_DATA_URL = required('AMPLIFY_DATA_URL', snapshot, ['AMPLIFY_DATA_URL'], allowTestPlaceholders);

  const AMPLIFY_PROJECT_REGION = required('AMPLIFY_PROJECT_REGION', snapshot, ['AMPLIFY_PROJECT_REGION'], allowTestPlaceholders);

  const AWS_S3_BUCKET = required('AWS_S3_BUCKET', snapshot, ['AWS_S3_BUCKET'], allowTestPlaceholders);

  const AWS_S3_BUCKET_REGION = required('AWS_S3_BUCKET_REGION', snapshot, ['AWS_S3_BUCKET_REGION'], allowTestPlaceholders);

  assertHttpsUrl('DRIVER_API_URL', DRIVER_API_URL);
  assertHttpsUrl('AMPLIFY_DATA_URL', AMPLIFY_DATA_URL);
  if (!/^[a-z]{2}(?:-[a-z0-9]+)+-\d$/.test(AMPLIFY_PROJECT_REGION)) {
    throw new Error('[Config] AMPLIFY_PROJECT_REGION is not a valid AWS region.');
  }
  if (!AMPLIFY_AUTH_USER_POOL_ID.startsWith(`${AMPLIFY_PROJECT_REGION}_`)) {
    throw new Error('[Config] AMPLIFY_AUTH_USER_POOL_ID does not belong to AMPLIFY_PROJECT_REGION.');
  }
  if (!AMPLIFY_AUTH_IDENTITY_POOL_ID.startsWith(`${AMPLIFY_PROJECT_REGION}:`)) {
    throw new Error('[Config] AMPLIFY_AUTH_IDENTITY_POOL_ID does not belong to AMPLIFY_PROJECT_REGION.');
  }
  if (AWS_S3_BUCKET_REGION !== AMPLIFY_PROJECT_REGION) {
    throw new Error('[Config] Cognito, AppSync and S3 regions must match AMPLIFY_PROJECT_REGION.');
  }
  const dataHost = AMPLIFY_DATA_URL.match(/^https:\/\/([^/]+)/i)?.[1] ?? '';
  const appSyncRegion = dataHost.match(/\.appsync-api\.([a-z0-9-]+)\.amazonaws\.com$/)?.[1];
  if (appSyncRegion && appSyncRegion !== AMPLIFY_PROJECT_REGION) {
    throw new Error('[Config] AMPLIFY_DATA_URL does not belong to AMPLIFY_PROJECT_REGION.');
  }

  return {
    GOOGLE_MAPS_API_KEY: required('GOOGLE_MAPS_API_KEY', snapshot, ['GOOGLE_MAPS_API_KEY'], allowTestPlaceholders),
    DRIVER_API_URL,
    REST_GEO_BASE_URL: required('REST_GEO_BASE_URL', snapshot, ['REST_GEO_BASE_URL'], allowTestPlaceholders),
    DEMAND_ZONES_URL: optional(snapshot, 'DEMAND_ZONES_URL'),
    STRIPE_PUBLISHABLE_KEY,
    CHAT_CRYPTO_SALT,
    AMPLIFY: {
      PROJECT_REGION: AMPLIFY_PROJECT_REGION,
      APPSYNC_REGION: AMPLIFY_PROJECT_REGION,
      APPSYNC_AUTH_TYPE: 'AMAZON_COGNITO_USER_POOLS' as const,
      AUTH_USER_POOL_ID: AMPLIFY_AUTH_USER_POOL_ID,
      AUTH_USER_POOL_CLIENT_ID: AMPLIFY_AUTH_USER_POOL_CLIENT_ID,
      AUTH_IDENTITY_POOL_ID: AMPLIFY_AUTH_IDENTITY_POOL_ID,
      DATA_URL: AMPLIFY_DATA_URL,
      AWS_S3_BUCKET,
      AWS_S3_BUCKET_REGION,
    },
  } as const;
};

const runtimeEnv: DriverConfigEnv = {
  GOOGLE_MAPS_API_KEY: _GOOGLE_MAPS_API_KEY,
  DRIVER_API_URL: _DRIVER_API_URL,
  REST_GEO_BASE_URL: _REST_GEO_BASE_URL,
  DEMAND_ZONES_URL: _DEMAND_ZONES_URL,
  STRIPE_PUBLISHABLE_KEY: _STRIPE_PUBLISHABLE_KEY,
  CHAT_CRYPTO_SALT: _CHAT_CRYPTO_SALT,
  AMPLIFY_PROJECT_REGION: _AMPLIFY_PROJECT_REGION,
  AMPLIFY_AUTH_USER_POOL_ID: _AMPLIFY_AUTH_USER_POOL_ID,
  AMPLIFY_AUTH_USER_POOL_CLIENT_ID: _AMPLIFY_AUTH_USER_POOL_CLIENT_ID,
  AMPLIFY_AUTH_IDENTITY_POOL_ID: _AMPLIFY_AUTH_IDENTITY_POOL_ID,
  AMPLIFY_DATA_URL: _AMPLIFY_DATA_URL,
  AWS_S3_BUCKET: _AWS_S3_BUCKET,
  AWS_S3_BUCKET_REGION: _AWS_S3_BUCKET_REGION,
};

export const config = buildConfigFromEnv(runtimeEnv, { allowTestPlaceholders: isTest });

export const {
  GOOGLE_MAPS_API_KEY,
  REST_GEO_BASE_URL,
  CHAT_CRYPTO_SALT,
} = config;

export default config;
