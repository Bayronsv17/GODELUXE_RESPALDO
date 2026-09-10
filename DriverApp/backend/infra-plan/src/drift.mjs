import { canonicalJson, sha256 } from './canonical.mjs';
import { verifyAppSyncAuthPlan } from './plan-verifier.mjs';

export function verifyObservedAppSyncState(plan, observed) {
  if (!plan || typeof plan !== 'object' || !observed || typeof observed !== 'object') throw new Error('INVALID_DRIFT_INPUT');
  try { verifyAppSyncAuthPlan(plan); } catch { throw new Error('PLAN_INTEGRITY_FAILED'); }
  const allowed = ['target', 'authentication'];
  const unexpected = Object.keys(observed).filter(key => !allowed.includes(key));
  if (unexpected.length) throw new Error('OBSERVED_STATE_UNKNOWN_FIELDS');
  if (canonicalJson(observed.target) !== canonicalJson(plan.postDeployVerification.expectedTarget)) {
    return { verified: false, drift: true, reason: 'TARGET_MISMATCH', applySupported: false };
  }
  if (canonicalJson(observed.authentication) !== canonicalJson(plan.postDeployVerification.expectedAuthentication)) {
    return { verified: false, drift: true, reason: 'AUTHENTICATION_MISMATCH', applySupported: false };
  }
  return {
    verified: true,
    drift: false,
    reason: null,
    targetSha256: plan.targetSha256,
    authenticationSha256: sha256(observed.authentication),
    applySupported: false,
  };
}
