import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAppSyncAuthPlan } from '../src/appsync-auth-plan.mjs';
import { verifyObservedAppSyncState } from '../src/drift.mjs';

const input = {
  schemaVersion: 1,
  environment: 'sandbox',
  awsAccountId: '123456789012',
  apiId: 'abcdefghijklmnopqrstuvwx12',
  apiName: 'amplifyData-sandbox',
  region: 'us-east-1',
  userPoolId: 'us-east-1_Current123',
  passengerClientId: 'passengerclientid1234567890',
  driverClientId: 'driverclientid1234567890123',
  previousState: {
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: { userPoolId: 'us-east-1_OldPool123', awsRegion: 'us-east-1', defaultAction: 'ALLOW' },
    additionalAuthenticationProviders: [{ authenticationType: 'API_KEY' }, { authenticationType: 'AWS_IAM' }],
  },
};

test('read-only post-deploy snapshot must match target and complete auth state exactly', () => {
  const plan = buildAppSyncAuthPlan(input, { generatedAt: '2026-09-03T00:00:00.000Z' });
  const result = verifyObservedAppSyncState(plan, { target: plan.target, authentication: plan.after });
  assert.equal(result.verified, true);
  assert.equal(result.drift, false);
  assert.equal(result.applySupported, false);
});

test('detects passenger-only regex drift without applying a correction', () => {
  const plan = buildAppSyncAuthPlan(input, { generatedAt: '2026-09-03T00:00:00.000Z' });
  const observed = {
    target: plan.target,
    authentication: {
      ...plan.after,
      userPoolConfig: { ...plan.after.userPoolConfig, appIdClientRegex: `^${input.passengerClientId}$` },
    },
  };
  assert.deepEqual(verifyObservedAppSyncState(plan, observed), {
    verified: false, drift: true, reason: 'AUTHENTICATION_MISMATCH', applySupported: false,
  });
});

test('detects account, API name, ID or region target drift', () => {
  const plan = buildAppSyncAuthPlan(input, { generatedAt: '2026-09-03T00:00:00.000Z' });
  const observed = { target: { ...plan.target, awsAccountId: '999999999999' }, authentication: plan.after };
  assert.equal(verifyObservedAppSyncState(plan, observed).reason, 'TARGET_MISMATCH');
});

test('refuses to verify a tampered plan', () => {
  const plan = buildAppSyncAuthPlan(input, { generatedAt: '2026-09-03T00:00:00.000Z' });
  assert.throws(
    () => verifyObservedAppSyncState({ ...plan, target: { ...plan.target, apiName: 'other' } }, { target: plan.target, authentication: plan.after }),
    /PLAN_INTEGRITY_FAILED/,
  );
});
