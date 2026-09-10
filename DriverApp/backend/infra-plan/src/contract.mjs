export const OWNERSHIP_DRIFT_GUARD = Object.freeze({
  promotionDecision: 'BLOCKED_UNTIL_SHARED_APPSYNC_AUTH_OWNERSHIP_IS_RESOLVED',
  conflictingOwner: 'origin/main:amplify/backend.ts',
  risk: 'Passenger infrastructure currently owns AppSync authorization and may restore a passenger-only client regex.',
  requiredResolution: 'Move the exact passenger-and-driver authentication contract into the shared infrastructure owner before promotion.',
});

export const APPLY_PRECONDITIONS = Object.freeze([
  'Obtain explicit authorization for the sandbox infrastructure change.',
  'Capture a fresh current default-auth state and all additional authentication providers.',
  'Verify the API ID, AWS account, region, User Pool and both mobile client IDs against the sandbox inventory.',
  'Verify the live state still equals before and preserve all additional authentication providers.',
  'Create a separately reviewed apply artifact; this generator is not executable infrastructure.',
  'Run passenger and driver authentication contract tests before and after the change.',
]);

export const ROLLBACK_PRECONDITIONS = Object.freeze([
  'Confirm the current state equals this plan after state.',
  'Restore default and additional authentication providers exactly as captured in before.',
  'Require separate rollback authorization and record its audit evidence.',
]);
