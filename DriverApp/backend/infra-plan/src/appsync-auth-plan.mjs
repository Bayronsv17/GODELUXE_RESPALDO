import { canonicalJson, sha256 } from './canonical.mjs';
import { APPLY_PRECONDITIONS, OWNERSHIP_DRIFT_GUARD, ROLLBACK_PRECONDITIONS } from './contract.mjs';
import { validateInput } from './validation.mjs';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildAppSyncAuthPlan(rawInput, options = {}) {
  const input = validateInput(rawInput);
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  if (!Number.isFinite(Date.parse(generatedAt))) throw new Error('INVALID_GENERATED_AT');

  const appIdClientRegex = `^(?:${escapeRegex(input.passengerClientId)}|${escapeRegex(input.driverClientId)})$`;
  const after = {
    authenticationType: 'AMAZON_COGNITO_USER_POOLS',
    userPoolConfig: {
      userPoolId: input.userPoolId,
      awsRegion: input.region,
      defaultAction: 'ALLOW',
      appIdClientRegex,
    },
    additionalAuthenticationProviders: input.previousStateComplete
      ? input.previousState.additionalAuthenticationProviders
      : null,
  };
  const before = input.previousStateComplete ? input.previousState : null;
  const beforeDefault = before === null ? null : Object.fromEntries(
    Object.entries(before).filter(([key]) => key !== 'additionalAuthenticationProviders'),
  );
  const afterDefault = Object.fromEntries(
    Object.entries(after).filter(([key]) => key !== 'additionalAuthenticationProviders'),
  );
  const noChange = before !== null
    && canonicalJson(beforeDefault) === canonicalJson(afterDefault)
    && canonicalJson(before.additionalAuthenticationProviders) === canonicalJson(after.additionalAuthenticationProviders);
  const target = {
    service: 'AWS AppSync',
    awsAccountId: input.awsAccountId,
    apiId: input.apiId,
    apiName: input.apiName,
    region: input.region,
  };
  const missingEvidence = [...input.missingPreviousStateFields];
  const compatibilityBlockers = before?.additionalAuthenticationProviders
    ?.some(provider => provider.authenticationType === 'AMAZON_COGNITO_USER_POOLS')
    ? ['CAPTURED_ADDITIONAL_COGNITO_WOULD_COLLIDE_WITH_PROPOSED_DEFAULT']
    : [];

  const body = {
    schemaVersion: 1,
    mode: 'OFFLINE_DRY_RUN',
    applySupported: false,
    environment: 'sandbox',
    generatedAt,
    target,
    targetSha256: sha256(target),
    sourceInputSha256: sha256(input),
    decision: missingEvidence.length
      ? 'BLOCKED_CAPTURE_COMPLETE_CURRENT_STATE'
      : compatibilityBlockers.length
        ? 'BLOCKED_UNSUPPORTED_AUTH_MODE_MIGRATION'
        : noChange ? 'NO_CHANGE' : 'READY_FOR_EXPLICIT_REVIEW',
    missingEvidence,
    compatibilityBlockers,
    before,
    after,
    clientAdmission: {
      userPoolId: input.userPoolId,
      awsRegion: input.region,
      acceptedAppClientIds: [input.passengerClientId, input.driverClientId],
      anchoredFullMatch: true,
      acceptsAnyOtherClientId: false,
    },
    additionalAuthenticationProviders: {
      policy: 'PRESERVE_EXACT_CAPTURED_ARRAY',
      captured: before?.additionalAuthenticationProviders ?? null,
      proposed: after.additionalAuthenticationProviders,
      exactCanonicalMatch: before !== null
        && canonicalJson(before.additionalAuthenticationProviders) === canonicalJson(after.additionalAuthenticationProviders),
    },
    ownershipDriftGuard: { ...OWNERSHIP_DRIFT_GUARD },
    postDeployVerification: {
      mode: 'READ_ONLY_SNAPSHOT_COMPARISON',
      expectedTarget: target,
      expectedAuthentication: after,
      exactCanonicalMatchRequired: true,
      applySupported: false,
    },
    applyPreconditions: [...APPLY_PRECONDITIONS],
    rollback: before === null ? {
      available: false,
      reason: `Complete restorable state is unavailable: ${missingEvidence.join(', ') || 'unknown evidence gap'}.`,
    } : {
      available: true,
      desiredGraphqlApiAuthentication: before,
      preconditions: [...ROLLBACK_PRECONDITIONS],
    },
  };

  return { ...body, planSha256: sha256(body), canonicalPlan: canonicalJson(body) };
}
