import { buildConfigFromEnv } from '../env';

const baseEnv = {
  GOOGLE_MAPS_API_KEY: 'gmaps-test-key',
  DRIVER_API_URL: 'https://driver.example.test/api',
  REST_GEO_BASE_URL: 'https://geo.example.test',
  STRIPE_PUBLISHABLE_KEY: 'pk_test_123456',
  CHAT_CRYPTO_SALT: 'shared-test-chat-salt-1234',
  AMPLIFY_PROJECT_REGION: 'us-east-1',
  AMPLIFY_AUTH_USER_POOL_ID: 'us-east-1_pool',
  AMPLIFY_AUTH_USER_POOL_CLIENT_ID: 'client-id',
  AMPLIFY_AUTH_IDENTITY_POOL_ID: 'us-east-1:identity',
  AMPLIFY_DATA_URL: 'https://driver.example.test/graphql',
  AWS_S3_BUCKET: 'driver-bucket',
  AWS_S3_BUCKET_REGION: 'us-east-1',
} as const;

describe('config/env canonical contract', () => {
  it('keeps only canonical values on the runtime config', () => {
    const config = buildConfigFromEnv(baseEnv);

    expect(config.DRIVER_API_URL).toBe(baseEnv.DRIVER_API_URL);
    expect(config.AMPLIFY.AUTH_USER_POOL_ID).toBe(baseEnv.AMPLIFY_AUTH_USER_POOL_ID);
    expect(config.AMPLIFY.AUTH_USER_POOL_CLIENT_ID).toBe(baseEnv.AMPLIFY_AUTH_USER_POOL_CLIENT_ID);
    expect(config.AMPLIFY.AUTH_IDENTITY_POOL_ID).toBe(baseEnv.AMPLIFY_AUTH_IDENTITY_POOL_ID);
    expect(config.AMPLIFY.DATA_URL).toBe(baseEnv.AMPLIFY_DATA_URL);
    expect(config.AMPLIFY.AWS_S3_BUCKET).toBe(baseEnv.AWS_S3_BUCKET);
    expect(config.AMPLIFY.AWS_S3_BUCKET_REGION).toBe(baseEnv.AWS_S3_BUCKET_REGION);
    expect(config.AMPLIFY.APPSYNC_AUTH_TYPE).toBe('AMAZON_COGNITO_USER_POOLS');
  });

  it('rejects legacy aliases when the canonical names are missing', () => {
    expect(() => buildConfigFromEnv({
      GOOGLE_MAPS_API_KEY: baseEnv.GOOGLE_MAPS_API_KEY,
      REST_MAIN_BASE_URL: 'https://driver-legacy.example.test/api',
      REST_GEO_BASE_URL: baseEnv.REST_GEO_BASE_URL,
      STRIPE_PUBLISHABLE_KEY: baseEnv.STRIPE_PUBLISHABLE_KEY,
      CHAT_CRYPTO_SALT: baseEnv.CHAT_CRYPTO_SALT,
      AMPLIFY_PROJECT_REGION: baseEnv.AMPLIFY_PROJECT_REGION,
      AMPLIFY_USER_POOL_ID: 'us-east-1_legacyPool',
      AMPLIFY_USER_POOL_WEB_CLIENT_ID: 'legacyClientId',
      AMPLIFY_COGNITO_IDENTITY_POOL_ID: 'us-east-1:legacyIdentity',
      AMPLIFY_APPSYNC_GRAPHQL_ENDPOINT: 'https://legacy.example.test/graphql',
      AMPLIFY_S3_BUCKET: 'legacy-bucket',
      AMPLIFY_S3_BUCKET_REGION: 'us-east-1',
    } as any)).toThrow('DRIVER_API_URL is not defined');
  });

  it('uses the canonical project region for Cognito and AppSync', () => {
    const config = buildConfigFromEnv(baseEnv);
    expect(config.AMPLIFY.PROJECT_REGION).toBe('us-east-1');
    expect(config.AMPLIFY.APPSYNC_REGION).toBe('us-east-1');
  });

  it('redacts the raw Stripe key when validation fails', () => {
    const rawKey = 'not-a-real-stripe-key';

    expect(() => buildConfigFromEnv({
      ...baseEnv,
      STRIPE_PUBLISHABLE_KEY: rawKey,
    })).toThrow('[redacted]');

    try {
      buildConfigFromEnv({
        ...baseEnv,
        STRIPE_PUBLISHABLE_KEY: rawKey,
      });
    } catch (error) {
      expect(String(error)).not.toContain(rawKey);
      expect(String(error)).toContain('[redacted]');
    }
  });

  it('rejects a Cognito pool from another configured region', () => {
    expect(() => buildConfigFromEnv({
      ...baseEnv,
      AMPLIFY_AUTH_USER_POOL_ID: 'us-west-2_wrongPool',
    })).toThrow('AMPLIFY_AUTH_USER_POOL_ID does not belong');
  });

  it('rejects a placeholder chat salt so both apps cannot silently diverge', () => {
    expect(() => buildConfigFromEnv({
      ...baseEnv,
      CHAT_CRYPTO_SALT: 'replace_with_salt',
    })).toThrow('CHAT_CRYPTO_SALT');
  });
});
