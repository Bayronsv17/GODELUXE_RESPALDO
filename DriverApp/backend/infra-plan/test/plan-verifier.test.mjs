import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAppSyncAuthPlan } from '../src/appsync-auth-plan.mjs';
import { canonicalJson, sha256 } from '../src/canonical.mjs';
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
  userPoolConfig: { userPoolId: 'us-east-1_OldPool123', awsRegion: 'us-east-1', defaultAction: 'ALLOW' },
  additionalAuthenticationProviders: [{ authenticationType: 'API_KEY' }, { authenticationType: 'AWS_IAM' }],
};
const generatedAt = '2026-09-03T00:00:00.000Z';

function rehash(plan) {
  const { planSha256, canonicalPlan, ...body } = plan;
  return { ...body, planSha256: sha256(body), canonicalPlan: canonicalJson(body) };
}

test('semantically verifies both READY and complete BLOCKED plans', () => {
  const ready = buildAppSyncAuthPlan({ ...baseInput, previousState }, { generatedAt });
  const blocked = buildAppSyncAuthPlan(baseInput, { generatedAt });
  assert.equal(verifyAppSyncAuthPlan(ready).decision, 'READY_FOR_EXPLICIT_REVIEW');
  assert.equal(verifyAppSyncAuthPlan(blocked).decision, 'BLOCKED_CAPTURE_COMPLETE_CURRENT_STATE');
});

test('rejects a rehashed plan whose after User Pool was replaced', () => {
  const plan = buildAppSyncAuthPlan({ ...baseInput, previousState }, { generatedAt });
  const rogue = rehash({
    ...plan,
    after: { ...plan.after, userPoolConfig: { ...plan.after.userPoolConfig, userPoolId: 'us-east-1_RoguePool999' } },
  });
  assert.throws(() => verifyAppSyncAuthPlan(rogue), error => error.code === 'AFTER_COGNITO_INVALID');
});

test('rejects a rehashed wildcard regex even when hashes are internally valid', () => {
  const plan = buildAppSyncAuthPlan({ ...baseInput, previousState }, { generatedAt });
  const rogue = rehash({
    ...plan,
    after: { ...plan.after, userPoolConfig: { ...plan.after.userPoolConfig, appIdClientRegex: '.*' } },
  });
  assert.throws(() => verifyAppSyncAuthPlan(rogue), error => error.code === 'CLIENT_REGEX_INVALID');
});

test('rejects rehashed plan schema additions and rollback drift', () => {
  const plan = buildAppSyncAuthPlan({ ...baseInput, previousState }, { generatedAt });
  assert.throws(() => verifyAppSyncAuthPlan(rehash({ ...plan, executableCommand: 'none' })), error => error.code === 'PLAN_SCHEMA_INVALID');
  assert.throws(
    () => verifyAppSyncAuthPlan(rehash({
      ...plan,
      rollback: { ...plan.rollback, desiredGraphqlApiAuthentication: { ...previousState, authenticationType: 'AWS_IAM' } },
    })),
    error => error.code === 'ROLLBACK_INVALID',
  );
});

test('rejects rehashed authorization shortcuts and weakened ownership guidance', () => {
  const plan = buildAppSyncAuthPlan({ ...baseInput, previousState }, { generatedAt });
  assert.throws(
    () => verifyAppSyncAuthPlan(rehash({ ...plan, applyPreconditions: ['apply now'] })),
    error => error.code === 'APPLY_PRECONDITIONS_INVALID',
  );
  assert.throws(
    () => verifyAppSyncAuthPlan(rehash({
      ...plan,
      rollback: { ...plan.rollback, preconditions: ['restore without checking'] },
    })),
    error => error.code === 'ROLLBACK_INVALID',
  );
  assert.throws(
    () => verifyAppSyncAuthPlan(rehash({
      ...plan,
      ownershipDriftGuard: { ...plan.ownershipDriftGuard, risk: 'none' },
    })),
    error => error.code === 'OWNERSHIP_GUARD_INVALID',
  );
});
