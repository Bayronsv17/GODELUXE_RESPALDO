import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig, REQUIRED_ENV_VARS } from '../src/config.js';

const completeEnv = () => ({
  ...Object.fromEntries(REQUIRED_ENV_VARS.map(name => [name, `test-${name.toLowerCase()}`])),
  FINANCIAL_LEDGER_CUTOVER_AT: '2026-09-04T18:00:00.000Z',
});

test('loads a valid backend configuration when canonical tables have no GSIs', () => {
  const env = {
    ...completeEnv(),
    AWS_REGION: 'us-east-1',
    COGNITO_ISSUER: 'https://cognito-idp.us-east-1.amazonaws.com/pool/',
    COGNITO_DRIVER_APP_CLIENT_IDS: 'driver-client',
    APPSYNC_GRAPHQL_URL: 'https://example.appsync-api.us-east-1.amazonaws.com/graphql',
  };

  const config = loadConfig(env);

  assert.deepEqual(config.indexes, {
    orderStatus: undefined,
    carUser: undefined,
    providerUser: undefined,
    payoutProvider: undefined,
    balanceProvider: undefined,
  });
  assert.deepEqual(config.auth.appClientIds, ['driver-client']);
  assert.equal(config.auth.issuer, 'https://cognito-idp.us-east-1.amazonaws.com/pool');
  assert.equal(config.passengerAuth, null);
  assert.equal(config.financialLedgerCutoverAt, '2026-09-04T18:00:00.000Z');
});

test('financial ledger cutover is required and accepts only canonical UTC timestamps', () => {
  const env = {
    ...completeEnv(),
    AWS_REGION: 'us-east-1',
    COGNITO_ISSUER: 'https://issuer.example',
    COGNITO_DRIVER_APP_CLIENT_IDS: 'driver-client',
    APPSYNC_GRAPHQL_URL: 'https://example.appsync-api.us-east-1.amazonaws.com/graphql',
  };
  assert.throws(
    () => loadConfig({ ...env, FINANCIAL_LEDGER_CUTOVER_AT: '' }),
    error => error.code === 'CONFIG_INVALID' && error.details.missing.includes('FINANCIAL_LEDGER_CUTOVER_AT'),
  );
  for (const invalid of ['2026-09-04', '2026-09-04T18:00:00Z', '2026-09-04T11:00:00.000-07:00', 'not-a-date']) {
    assert.throws(() => loadConfig({ ...env, FINANCIAL_LEDGER_CUTOVER_AT: invalid }), error => error.code === 'CONFIG_INVALID');
  }
});

test('passenger rating routes require their own Cognito issuer and client configuration', () => {
  const env = {
    ...completeEnv(),
    AWS_REGION: 'us-east-1',
    COGNITO_ISSUER: 'https://issuer.example',
    COGNITO_DRIVER_APP_CLIENT_IDS: 'driver-client',
    COGNITO_PASSENGER_ISSUER: 'https://passenger.example',
    COGNITO_PASSENGER_APP_CLIENT_IDS: 'passenger-client',
    APPSYNC_GRAPHQL_URL: 'https://example.appsync-api.us-east-1.amazonaws.com/graphql',
  };
  const config = loadConfig(env, { requirePassengerAuth: true });
  assert.deepEqual(config.passengerAuth.appClientIds, ['passenger-client']);
  assert.equal(config.passengerAuth.issuer, 'https://passenger.example');
  assert.equal(config.passengerAuth.requiredGroup, null);
  assert.equal(loadConfig({ ...env, COGNITO_PASSENGER_GROUP: '' }, { requirePassengerAuth: true }).passengerAuth.requiredGroup, null);
  assert.equal(loadConfig({ ...env, COGNITO_PASSENGER_GROUP: 'Passenger' }, { requirePassengerAuth: true }).passengerAuth.requiredGroup, 'Passenger');
  assert.throws(
    () => loadConfig({ ...env, COGNITO_PASSENGER_APP_CLIENT_IDS: '' }, { requirePassengerAuth: true }),
    error => error.code === 'CONFIG_INVALID' && error.details.missing.includes('COGNITO_PASSENGER_APP_CLIENT_IDS'),
  );
  assert.throws(
    () => loadConfig({ ...env, COGNITO_PASSENGER_GROUP: 'bad group name' }, { requirePassengerAuth: true }),
    error => error.code === 'CONFIG_INVALID',
  );
});

test('location and nearby configuration require only canonical DynamoDB and AppSync', () => {
  const env = {
    ...completeEnv(),
    AWS_REGION: 'us-east-1',
    COGNITO_ISSUER: 'https://issuer.example',
    COGNITO_DRIVER_APP_CLIENT_IDS: 'driver-client',
    APPSYNC_GRAPHQL_URL: 'https://example.appsync-api.us-east-1.amazonaws.com/graphql',
  };

  const config = loadConfig(env);
  assert.equal(Object.hasOwn(config, 'redis'), false);
  assert.equal(config.tables.car, env.CAR_TABLE_NAME);
  assert.equal(config.appsyncGraphqlUrl, env.APPSYNC_GRAPHQL_URL);
});

test('FCM dispatcher requires only a secret ARN reference and validates its TTL', () => {
  const env = {
    ...completeEnv(),
    AWS_REGION: 'us-east-1',
    COGNITO_ISSUER: 'https://issuer.example',
    COGNITO_DRIVER_APP_CLIENT_IDS: 'driver-client',
    APPSYNC_GRAPHQL_URL: 'https://example.appsync-api.us-east-1.amazonaws.com/graphql',
  };
  assert.throws(
    () => loadConfig(env, { requireFcmConfig: true }),
    error => error.code === 'CONFIG_INVALID' && error.details.missing.includes('FCM_SERVICE_ACCOUNT_SECRET_ARN'),
  );

  const config = loadConfig({
    ...env,
    FCM_SERVICE_ACCOUNT_SECRET_ARN: 'arn:aws:secretsmanager:region:account:secret:fcm',
    ORDER_OFFER_TTL_SECONDS: '90',
  }, { requireFcmConfig: true });
  assert.equal(config.fcm.serviceAccountSecretArn, 'arn:aws:secretsmanager:region:account:secret:fcm');
  assert.equal(config.fcm.offerTtlSeconds, 90);

  assert.throws(
    () => loadConfig({ ...env, FCM_SERVICE_ACCOUNT_SECRET_ARN: 'arn:test', ORDER_OFFER_TTL_SECONDS: '600' }, { requireFcmConfig: true }),
    error => error.code === 'CONFIG_INVALID',
  );
});

test('cancellation sweep batch size is bounded', () => {
  const env = {
    ...completeEnv(),
    AWS_REGION: 'us-east-1',
    COGNITO_ISSUER: 'https://issuer.example',
    COGNITO_DRIVER_APP_CLIENT_IDS: 'driver-client',
    APPSYNC_GRAPHQL_URL: 'https://example.appsync-api.us-east-1.amazonaws.com/graphql',
    CANCELLATION_SWEEP_LIMIT: '40',
  };
  assert.equal(loadConfig(env).reconciliation.cancellationSweepLimit, 40);
  assert.throws(() => loadConfig({ ...env, CANCELLATION_SWEEP_LIMIT: '500' }), error => error.code === 'CONFIG_INVALID');
});

test('Stripe configuration accepts only a Secrets Manager ARN and exact HTTPS origins', () => {
  const env = {
    ...completeEnv(),
    AWS_REGION: 'us-east-1',
    COGNITO_ISSUER: 'https://issuer.example',
    COGNITO_DRIVER_APP_CLIENT_IDS: 'driver-client',
    APPSYNC_GRAPHQL_URL: 'https://example.appsync-api.us-east-1.amazonaws.com/graphql',
    STRIPE_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:godeluxe-stripe',
    STRIPE_CONNECT_WEBHOOK_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:godeluxe-connect-webhook',
    STRIPE_EXPECTED_LIVEMODE: 'false',
    STRIPE_ONBOARDING_RETURN_ORIGINS: 'https://driver.example, https://sandbox.driver.example/',
  };
  const config = loadConfig(env);
  assert.equal(config.stripe.secretArn, env.STRIPE_SECRET_ARN);
  assert.equal(config.stripe.webhookSecretArn, env.STRIPE_CONNECT_WEBHOOK_SECRET_ARN);
  assert.equal(config.stripe.expectedLivemode, false);
  assert.deepEqual(config.stripe.onboardingReturnOrigins, ['https://driver.example', 'https://sandbox.driver.example']);
  assert.throws(
    () => loadConfig({ ...env, STRIPE_SECRET_ARN: 'sk_test_must_not_be_an_env_value' }),
    error => error.code === 'CONFIG_INVALID',
  );
  assert.throws(
    () => loadConfig({ ...env, STRIPE_ONBOARDING_RETURN_ORIGINS: 'https://driver.example/callback' }),
    error => error.code === 'CONFIG_INVALID',
  );
  assert.throws(
    () => loadConfig({ ...env, STRIPE_ONBOARDING_RETURN_ORIGINS: 'http://driver.example' }),
    error => error.code === 'CONFIG_INVALID',
  );
  assert.throws(
    () => loadConfig({ ...env, STRIPE_CONNECT_WEBHOOK_SECRET_ARN: 'whsec_must_not_be_an_env_value' }),
    error => error.code === 'CONFIG_INVALID',
  );
  assert.throws(
    () => loadConfig({ ...env, STRIPE_EXPECTED_LIVEMODE: 'sandbox' }),
    error => error.code === 'CONFIG_INVALID',
  );
});

test('Connect webhook bootstrap requires both endpoint-specific and API secret ARNs', () => {
  const env = {
    ...completeEnv(),
    AWS_REGION: 'us-east-1',
    COGNITO_ISSUER: 'https://issuer.example',
    COGNITO_DRIVER_APP_CLIENT_IDS: 'driver-client',
    APPSYNC_GRAPHQL_URL: 'https://example.appsync-api.us-east-1.amazonaws.com/graphql',
  };
  assert.throws(
    () => loadConfig(env, { requireStripeWebhookConfig: true }),
    error => error.code === 'CONFIG_INVALID'
      && error.details.missing.includes('STRIPE_SECRET_ARN')
      && error.details.missing.includes('STRIPE_CONNECT_WEBHOOK_SECRET_ARN'),
  );
});
