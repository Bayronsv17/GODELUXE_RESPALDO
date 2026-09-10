import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAppSyncAuthPlan } from '../src/appsync-auth-plan.mjs';
import { verifyAppSyncAuthPlan } from '../src/plan-verifier.mjs';

const baseInput = {
  schemaVersion: 1,
  environment: 'sandbox',
  awsAccountId: '123456789012',
  apiId: 'abcdefghijklmnopqrstuvwx12',
  apiName: 'amplifyData-sandbox',
  region: 'us-east-1',
  userPoolId: 'us-east-1_Current123',
  passengerClientId: 'passengerclientid1234567890',
  driverClientId: 'driverclientid1234567890123',
};

const previousState = {
  authenticationType: 'AMAZON_COGNITO_USER_POOLS',
  userPoolConfig: {
    userPoolId: 'us-east-1_OldPool123',
    awsRegion: 'us-east-1',
    defaultAction: 'ALLOW',
    appIdClientRegex: '^oldclientid123456789012345$',
  },
  additionalAuthenticationProviders: [
    { authenticationType: 'API_KEY' },
    { authenticationType: 'AWS_IAM' },
  ],
};

test('generates Cognito default auth with one anchored regex for exactly two clients', () => {
  const plan = buildAppSyncAuthPlan({ ...baseInput, previousState }, { generatedAt: '2026-09-02T12:00:00.000Z' });
  assert.equal(plan.after.authenticationType, 'AMAZON_COGNITO_USER_POOLS');
  assert.equal(plan.after.userPoolConfig.defaultAction, 'ALLOW');
  assert.equal(plan.after.userPoolConfig.appIdClientRegex, '^(?:passengerclientid1234567890|driverclientid1234567890123)$');
  assert.deepEqual(plan.clientAdmission.acceptedAppClientIds, [baseInput.passengerClientId, baseInput.driverClientId]);
  assert.equal(plan.clientAdmission.acceptsAnyOtherClientId, false);
  assert.deepEqual(plan.after.additionalAuthenticationProviders, previousState.additionalAuthenticationProviders);
  assert.equal(plan.additionalAuthenticationProviders.exactCanonicalMatch, true);
  assert.deepEqual(plan.target, {
    service: 'AWS AppSync', awsAccountId: '123456789012', apiId: baseInput.apiId,
    apiName: 'amplifyData-sandbox', region: 'us-east-1',
  });
});

test('includes before and rollback when previous state is supplied', () => {
  const plan = buildAppSyncAuthPlan({ ...baseInput, previousState }, { generatedAt: '2026-09-02T12:00:00.000Z' });
  assert.deepEqual(plan.before, previousState);
  assert.equal(plan.rollback.available, true);
  assert.deepEqual(plan.rollback.desiredGraphqlApiAuthentication, previousState);
  assert.equal(plan.decision, 'READY_FOR_EXPLICIT_REVIEW');
});

test('blocks any future apply when previous state is absent', () => {
  const plan = buildAppSyncAuthPlan(baseInput, { generatedAt: '2026-09-02T12:00:00.000Z' });
  assert.equal(plan.before, null);
  assert.equal(plan.rollback.available, false);
  assert.equal(plan.decision, 'BLOCKED_CAPTURE_COMPLETE_CURRENT_STATE');
  assert.equal(plan.applySupported, false);
});

test('rejects identical passenger and driver clients', () => {
  assert.throws(
    () => buildAppSyncAuthPlan({ ...baseInput, driverClientId: baseInput.passengerClientId }),
    error => error.code === 'CLIENT_IDS_MUST_BE_DISTINCT',
  );
});

test('rejects a User Pool from a different region', () => {
  assert.throws(
    () => buildAppSyncAuthPlan({ ...baseInput, userPoolId: 'us-west-2_Current123' }),
    error => error.code === 'USER_POOL_REGION_MISMATCH',
  );
});

test('rejects unknown fields and secret-like material', () => {
  assert.throws(
    () => buildAppSyncAuthPlan({ ...baseInput, command: 'anything' }),
    error => error.code === 'UNKNOWN_FIELDS',
  );
  assert.throws(
    () => buildAppSyncAuthPlan({ ...baseInput, clientSecret: 'not-allowed' }),
    error => error.code === 'SECRET_FIELD_REJECTED',
  );
});

test('recursively rejects AppSync API keys and permanent or temporary AWS access IDs', () => {
  for (const secretLikeValue of [
    'da2-abcdefghijklmnopqrstuvwxyz1234',
    'AKIAIOSFODNN7EXAMPLE',
    'ASIAIOSFODNN7EXAMPLE',
  ]) {
    assert.throws(
      () => buildAppSyncAuthPlan({
        ...baseInput,
        previousState: {
          ...previousState,
          additionalAuthenticationProviders: [
            ...previousState.additionalAuthenticationProviders,
            { authenticationType: 'OPENID_CONNECT', openIDConnectConfig: { issuer: 'https://identity.example.com', clientId: secretLikeValue } },
          ],
        },
      }),
      error => error.code === 'SECRET_LIKE_VALUE_REJECTED'
        && String(error.details).includes('additionalAuthenticationProviders[2].openIDConnectConfig.clientId'),
    );
  }
});

test('blocks READY when additional providers were not captured', () => {
  const { additionalAuthenticationProviders, ...incomplete } = previousState;
  const plan = buildAppSyncAuthPlan({ ...baseInput, previousState: incomplete });
  assert.equal(plan.decision, 'BLOCKED_CAPTURE_COMPLETE_CURRENT_STATE');
  assert.deepEqual(plan.missingEvidence, ['previousState.additionalAuthenticationProviders']);
  assert.equal(plan.before, null);
  assert.equal(plan.rollback.available, false);
});

test('normalizes restorable OIDC and Lambda providers without secret material', () => {
  const plan = buildAppSyncAuthPlan({
    ...baseInput,
    previousState: {
      authenticationType: 'OPENID_CONNECT',
      openIDConnectConfig: { issuer: 'https://identity.example.com/', clientId: 'public-client', iatTTL: 1000, authTTL: 2000 },
      additionalAuthenticationProviders: [{
        authenticationType: 'AWS_LAMBDA',
        lambdaAuthorizerConfig: {
          authorizerUri: 'arn:aws:lambda:us-east-1:123456789012:function:appsync-auth:live',
          authorizerResultTtlInSeconds: 60,
          identityValidationExpression: '^Bearer [A-Za-z0-9._-]+$',
        },
      }],
    },
  }, { generatedAt: '2026-09-02T12:00:00.000Z' });
  assert.equal(plan.before.authenticationType, 'OPENID_CONNECT');
  assert.equal(plan.before.additionalAuthenticationProviders[0].authenticationType, 'AWS_LAMBDA');
  assert.equal(plan.rollback.available, true);
});

test('Lambda authorizer requires a direct same-account and same-region function ARN', () => {
  const lambdaPreviousState = authorizerUri => ({
    authenticationType: 'AWS_LAMBDA',
    lambdaAuthorizerConfig: { authorizerUri },
    additionalAuthenticationProviders: [],
  });
  for (const authorizerUri of [
    'arn:aws:lambda:us-west-2:123456789012:function:appsync-auth',
    'arn:aws:lambda:us-east-1:999999999999:function:appsync-auth',
    'arn:aws-us-gov:lambda:us-east-1:123456789012:function:appsync-auth',
    'arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/arn:aws:lambda:us-east-1:123456789012:function:appsync-auth/invocations',
  ]) {
    assert.throws(
      () => buildAppSyncAuthPlan({ ...baseInput, previousState: lambdaPreviousState(authorizerUri) }),
      error => error.code === 'INVALID_LAMBDA_AUTHORIZER_URI',
    );
  }
  const unqualified = buildAppSyncAuthPlan({
    ...baseInput,
    previousState: lambdaPreviousState('arn:aws:lambda:us-east-1:123456789012:function:appsync-auth'),
  });
  assert.equal(unqualified.before.lambdaAuthorizerConfig.authorizerUri, 'arn:aws:lambda:us-east-1:123456789012:function:appsync-auth');
});

test('NO_CHANGE compares default auth separately while preserving additional providers', () => {
  const desiredPrevious = {
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: {
      userPoolId: baseInput.userPoolId,
      awsRegion: baseInput.region,
      defaultAction: 'ALLOW',
      appIdClientRegex: `^(?:${baseInput.passengerClientId}|${baseInput.driverClientId})$`,
    },
    additionalAuthenticationProviders: [{ authenticationType: 'AWS_IAM' }],
  };
  const plan = buildAppSyncAuthPlan({ ...baseInput, previousState: desiredPrevious });
  assert.equal(plan.decision, 'NO_CHANGE');
  assert.deepEqual(plan.after.additionalAuthenticationProviders, desiredPrevious.additionalAuthenticationProviders);
});

test('blocks migration when preserved additional Cognito would collide with the new default', () => {
  const plan = buildAppSyncAuthPlan({
    ...baseInput,
    previousState: {
      authenticationType: 'API_KEY',
      additionalAuthenticationProviders: [{
        authenticationType: 'AMAZON_COGNITO_USER_POOLS',
        userPoolConfig: {
          userPoolId: 'us-east-1_OldPool123', awsRegion: 'us-east-1', appIdClientRegex: '^additionalclient1234567890$',
        },
      }],
    },
  });
  assert.equal(plan.decision, 'BLOCKED_UNSUPPORTED_AUTH_MODE_MIGRATION');
  assert.deepEqual(plan.compatibilityBlockers, ['CAPTURED_ADDITIONAL_COGNITO_WOULD_COLLIDE_WITH_PROPOSED_DEFAULT']);
  assert.deepEqual(plan.after.additionalAuthenticationProviders, plan.before.additionalAuthenticationProviders);
  assert.equal(verifyAppSyncAuthPlan(plan).decision, 'BLOCKED_UNSUPPORTED_AUTH_MODE_MIGRATION');
});

test('additional Cognito normalizes without defaultAction and rejects that default-only field', () => {
  const additionalCognito = {
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: {
      userPoolId: 'us-east-1_OldPool123',
      awsRegion: 'us-east-1',
      appIdClientRegex: '^additionalclient1234567890$',
    },
  };
  const plan = buildAppSyncAuthPlan({
    ...baseInput,
    previousState: { authenticationType: 'API_KEY', additionalAuthenticationProviders: [additionalCognito] },
  });
  assert.deepEqual(plan.before.additionalAuthenticationProviders[0], additionalCognito);
  assert.equal(plan.before.additionalAuthenticationProviders[0].userPoolConfig.defaultAction, undefined);
  assert.equal(plan.decision, 'BLOCKED_UNSUPPORTED_AUTH_MODE_MIGRATION');

  assert.throws(
    () => buildAppSyncAuthPlan({
      ...baseInput,
      previousState: {
        authenticationType: 'API_KEY',
        additionalAuthenticationProviders: [{
          ...additionalCognito,
          userPoolConfig: { ...additionalCognito.userPoolConfig, defaultAction: 'ALLOW' },
        }],
      },
    }),
    error => error.code === 'UNKNOWN_FIELDS'
      && error.details.path === '$.previousState.additionalAuthenticationProviders[0].userPoolConfig'
      && error.details.fields.includes('defaultAction'),
  );
});

test('default Cognito still requires defaultAction', () => {
  const { defaultAction, ...incompleteUserPoolConfig } = previousState.userPoolConfig;
  assert.equal(defaultAction, 'ALLOW');
  assert.throws(
    () => buildAppSyncAuthPlan({
      ...baseInput,
      previousState: {
        authenticationType: 'AMAZON_COGNITO_USER_POOLS',
        userPoolConfig: incompleteUserPoolConfig,
        additionalAuthenticationProviders: [],
      },
    }),
    error => error.code === 'INVALID_PREVIOUS_DEFAULT_ACTION',
  );
});

test('plan is deterministic for the same input and timestamp', () => {
  const first = buildAppSyncAuthPlan({ ...baseInput, previousState }, { generatedAt: '2026-09-02T12:00:00.000Z' });
  const second = buildAppSyncAuthPlan({ ...baseInput, previousState }, { generatedAt: '2026-09-02T12:00:00.000Z' });
  assert.equal(first.planSha256, second.planSha256);
  assert.equal(first.canonicalPlan, second.canonicalPlan);
});
