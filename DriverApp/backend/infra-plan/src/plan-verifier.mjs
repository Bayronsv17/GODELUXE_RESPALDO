import { canonicalJson, sha256 } from './canonical.mjs';
import { APPLY_PRECONDITIONS, OWNERSHIP_DRIFT_GUARD, ROLLBACK_PRECONDITIONS } from './contract.mjs';
import { validateAuthenticationProvider } from './validation.mjs';

const PLAN_KEYS = Object.freeze([
  'schemaVersion', 'mode', 'applySupported', 'environment', 'generatedAt', 'target',
  'targetSha256', 'sourceInputSha256', 'decision', 'missingEvidence', 'compatibilityBlockers',
  'before', 'after', 'clientAdmission', 'additionalAuthenticationProviders', 'ownershipDriftGuard',
  'postDeployVerification', 'applyPreconditions', 'rollback', 'planSha256', 'canonicalPlan',
]);
const TARGET_KEYS = Object.freeze(['service', 'awsAccountId', 'apiId', 'apiName', 'region']);

function fail(code) { const error = new Error(code); error.code = code; throw error; }
function exactKeys(value, allowed, code) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(code);
  const actual = Object.keys(value).sort();
  const expected = [...allowed].sort();
  if (canonicalJson(actual) !== canonicalJson(expected)) fail(code);
}
function escapeRegex(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function validDigest(value) { return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); }

function validateTarget(target) {
  exactKeys(target, TARGET_KEYS, 'TARGET_SCHEMA_INVALID');
  if (target.service !== 'AWS AppSync'
    || typeof target.awsAccountId !== 'string' || !/^\d{12}$/.test(target.awsAccountId)
    || typeof target.apiId !== 'string' || !/^[a-z0-9]{20,64}$/.test(target.apiId)
    || typeof target.apiName !== 'string' || !target.apiName.trim()
    || typeof target.region !== 'string' || !/^[a-z]{2}(?:-gov)?-[a-z]+(?:-[a-z]+)?-\d+$/.test(target.region)) {
    fail('TARGET_INVALID');
  }
}

function validateAuthSnapshot(snapshot, target, {
  allowNull = false,
  allowUnknownAdditional = false,
  allowDefaultTypeCollision = false,
} = {}) {
  if (allowNull && snapshot === null) return null;
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) fail('AUTH_SNAPSHOT_INVALID');
  const { additionalAuthenticationProviders, ...defaultProvider } = snapshot;
  if (!Array.isArray(additionalAuthenticationProviders) && !(allowUnknownAdditional && additionalAuthenticationProviders === null)) fail('ADDITIONAL_AUTH_PROVIDERS_MISSING');
  const normalizedDefault = validateAuthenticationProvider(defaultProvider, {
    region: target.region, accountId: target.awsAccountId, path: '$.plan.defaultAuthentication', isDefault: true,
  });
  const normalizedAdditional = additionalAuthenticationProviders === null ? null : additionalAuthenticationProviders.map((provider, index) => validateAuthenticationProvider(provider, {
    region: target.region, accountId: target.awsAccountId, path: `$.plan.additionalAuthenticationProviders[${index}]`, isDefault: false,
  }));
  const types = normalizedAdditional?.map(provider => provider.authenticationType) ?? [];
  if (normalizedAdditional !== null && (
    new Set(types).size !== types.length ||
    (!allowDefaultTypeCollision && types.includes(normalizedDefault.authenticationType))
  )) fail('AUTH_PROVIDER_TYPES_INVALID');
  const normalized = { ...normalizedDefault, additionalAuthenticationProviders: normalizedAdditional };
  if (canonicalJson(normalized) !== canonicalJson(snapshot)) fail('AUTH_SNAPSHOT_NOT_NORMALIZED');
  return normalized;
}

export function verifyAppSyncAuthPlan(plan) {
  exactKeys(plan, PLAN_KEYS, 'PLAN_SCHEMA_INVALID');
  const { planSha256, canonicalPlan, ...body } = plan;
  if (plan.schemaVersion !== 1 || plan.mode !== 'OFFLINE_DRY_RUN' || plan.applySupported !== false || plan.environment !== 'sandbox') fail('PLAN_MODE_INVALID');
  if (!Number.isFinite(Date.parse(plan.generatedAt))) fail('GENERATED_AT_INVALID');
  if (!validDigest(planSha256) || !validDigest(plan.targetSha256) || !validDigest(plan.sourceInputSha256)) fail('PLAN_DIGEST_FORMAT_INVALID');
  if (canonicalJson(body) !== canonicalPlan) fail('CANONICAL_PLAN_MISMATCH');
  if (sha256(body) !== planSha256) fail('PLAN_DIGEST_MISMATCH');

  validateTarget(plan.target);
  if (sha256(plan.target) !== plan.targetSha256) fail('TARGET_DIGEST_MISMATCH');
  exactKeys(plan.clientAdmission, ['userPoolId', 'awsRegion', 'acceptedAppClientIds', 'anchoredFullMatch', 'acceptsAnyOtherClientId'], 'CLIENT_ADMISSION_SCHEMA_INVALID');
  const clients = plan.clientAdmission.acceptedAppClientIds;
  if (!Array.isArray(clients) || clients.length !== 2 || clients[0] === clients[1]
    || clients.some(value => typeof value !== 'string' || !/^[a-z0-9]{20,128}$/.test(value))
    || plan.clientAdmission.anchoredFullMatch !== true
    || plan.clientAdmission.acceptsAnyOtherClientId !== false
    || typeof plan.clientAdmission.userPoolId !== 'string'
    || typeof plan.clientAdmission.awsRegion !== 'string') fail('CLIENT_ADMISSION_INVALID');

  const before = validateAuthSnapshot(plan.before, plan.target, { allowNull: true });
  const exactCollisionBlocker = canonicalJson(plan.compatibilityBlockers) === canonicalJson([
    'CAPTURED_ADDITIONAL_COGNITO_WOULD_COLLIDE_WITH_PROPOSED_DEFAULT',
  ]);
  const after = validateAuthSnapshot(plan.after, plan.target, {
    allowUnknownAdditional: plan.before === null,
    allowDefaultTypeCollision: exactCollisionBlocker,
  });
  if (after.authenticationType !== 'AMAZON_COGNITO_USER_POOLS'
    || after.userPoolConfig.userPoolId !== plan.clientAdmission.userPoolId
    || after.userPoolConfig.awsRegion !== plan.target.region
    || after.userPoolConfig.awsRegion !== plan.clientAdmission.awsRegion
    || after.userPoolConfig.defaultAction !== 'ALLOW'
    || !after.userPoolConfig.userPoolId.startsWith(`${plan.target.region}_`)) fail('AFTER_COGNITO_INVALID');
  const expectedRegex = `^(?:${escapeRegex(clients[0])}|${escapeRegex(clients[1])})$`;
  if (after.userPoolConfig.appIdClientRegex !== expectedRegex) fail('CLIENT_REGEX_INVALID');

  exactKeys(plan.additionalAuthenticationProviders, ['policy', 'captured', 'proposed', 'exactCanonicalMatch'], 'ADDITIONAL_AUTH_METADATA_SCHEMA_INVALID');
  const beforeAdditional = before?.additionalAuthenticationProviders ?? null;
  if (plan.additionalAuthenticationProviders.policy !== 'PRESERVE_EXACT_CAPTURED_ARRAY'
    || canonicalJson(plan.additionalAuthenticationProviders.captured) !== canonicalJson(beforeAdditional)
    || canonicalJson(plan.additionalAuthenticationProviders.proposed) !== canonicalJson(after.additionalAuthenticationProviders)
    || plan.additionalAuthenticationProviders.exactCanonicalMatch !== (before !== null && canonicalJson(beforeAdditional) === canonicalJson(after.additionalAuthenticationProviders))) {
    fail('ADDITIONAL_AUTH_METADATA_INVALID');
  }
  if (before !== null && canonicalJson(beforeAdditional) !== canonicalJson(after.additionalAuthenticationProviders)) fail('ADDITIONAL_AUTH_DRIFT');

  if (!Array.isArray(plan.missingEvidence) || plan.missingEvidence.some(value => typeof value !== 'string')
    || !Array.isArray(plan.compatibilityBlockers) || plan.compatibilityBlockers.some(value => typeof value !== 'string')) fail('DECISION_EVIDENCE_INVALID');
  const allowedMissingEvidence = new Set(['previousState', 'previousState.additionalAuthenticationProviders']);
  if (plan.missingEvidence.some(value => !allowedMissingEvidence.has(value))
    || plan.missingEvidence.length > 1
    || (before === null && plan.missingEvidence.length !== 1)
    || (before !== null && plan.missingEvidence.length !== 0)) fail('DECISION_EVIDENCE_INVALID');
  const hasCognitoCollision = beforeAdditional?.some(provider => provider.authenticationType === 'AMAZON_COGNITO_USER_POOLS') ?? false;
  const expectedBlockers = hasCognitoCollision ? ['CAPTURED_ADDITIONAL_COGNITO_WOULD_COLLIDE_WITH_PROPOSED_DEFAULT'] : [];
  if (canonicalJson(plan.compatibilityBlockers) !== canonicalJson(expectedBlockers)) fail('COMPATIBILITY_BLOCKERS_INVALID');
  const beforeDefault = before === null ? null : Object.fromEntries(Object.entries(before).filter(([key]) => key !== 'additionalAuthenticationProviders'));
  const afterDefault = Object.fromEntries(Object.entries(after).filter(([key]) => key !== 'additionalAuthenticationProviders'));
  const noChange = before !== null && canonicalJson(beforeDefault) === canonicalJson(afterDefault);
  const expectedDecision = plan.missingEvidence.length
    ? 'BLOCKED_CAPTURE_COMPLETE_CURRENT_STATE'
    : expectedBlockers.length ? 'BLOCKED_UNSUPPORTED_AUTH_MODE_MIGRATION'
      : noChange ? 'NO_CHANGE' : 'READY_FOR_EXPLICIT_REVIEW';
  if (plan.decision !== expectedDecision) fail('DECISION_INVALID');
  if (plan.missingEvidence.length && before !== null) fail('INCOMPLETE_PLAN_HAS_BEFORE');
  if (!plan.missingEvidence.length && before === null) fail('COMPLETE_PLAN_MISSING_BEFORE');

  exactKeys(plan.ownershipDriftGuard, ['promotionDecision', 'conflictingOwner', 'risk', 'requiredResolution'], 'OWNERSHIP_GUARD_SCHEMA_INVALID');
  if (canonicalJson(plan.ownershipDriftGuard) !== canonicalJson(OWNERSHIP_DRIFT_GUARD)) fail('OWNERSHIP_GUARD_INVALID');
  exactKeys(plan.postDeployVerification, ['mode', 'expectedTarget', 'expectedAuthentication', 'exactCanonicalMatchRequired', 'applySupported'], 'POST_DEPLOY_SCHEMA_INVALID');
  if (plan.postDeployVerification.mode !== 'READ_ONLY_SNAPSHOT_COMPARISON'
    || plan.postDeployVerification.applySupported !== false
    || plan.postDeployVerification.exactCanonicalMatchRequired !== true
    || canonicalJson(plan.postDeployVerification.expectedTarget) !== canonicalJson(plan.target)
    || canonicalJson(plan.postDeployVerification.expectedAuthentication) !== canonicalJson(after)) fail('POST_DEPLOY_CONTRACT_INVALID');
  if (canonicalJson(plan.applyPreconditions) !== canonicalJson(APPLY_PRECONDITIONS)) fail('APPLY_PRECONDITIONS_INVALID');

  if (before === null) {
    exactKeys(plan.rollback, ['available', 'reason'], 'ROLLBACK_SCHEMA_INVALID');
    if (plan.rollback.available !== false || typeof plan.rollback.reason !== 'string' || !plan.rollback.reason) fail('ROLLBACK_INVALID');
  } else {
    exactKeys(plan.rollback, ['available', 'desiredGraphqlApiAuthentication', 'preconditions'], 'ROLLBACK_SCHEMA_INVALID');
    if (plan.rollback.available !== true
      || canonicalJson(plan.rollback.desiredGraphqlApiAuthentication) !== canonicalJson(before)
      || canonicalJson(plan.rollback.preconditions) !== canonicalJson(ROLLBACK_PRECONDITIONS)) fail('ROLLBACK_INVALID');
  }
  return { verified: true, decision: plan.decision, planSha256, targetSha256: plan.targetSha256 };
}
