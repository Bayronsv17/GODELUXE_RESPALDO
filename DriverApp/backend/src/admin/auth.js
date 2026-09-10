import { requireDriverIdentity } from '../auth.js';
import { forbidden } from '../errors.js';

export function requireAdminIdentity(event, config) {
  if (!config?.appClientIds?.length || !config.groupName) throw forbidden('ADMIN_NOT_CONFIGURED', 'Administrative access is not configured');
  const identity = requireDriverIdentity(event, config);
  const raw = event.requestContext.authorizer.jwt.claims['cognito:groups'];
  let groups = raw;
  // HTTP API claims can contain a JSON array or its string representation.
  if (typeof raw === 'string') {
    try { groups = JSON.parse(raw); } catch { groups = raw.replace(/^\[|\]$/g, '').split(',').map(value => value.trim()); }
  }
  if (!Array.isArray(groups) || !groups.includes(config.groupName)) {
    throw forbidden('ADMIN_ROLE_REQUIRED', 'Membership in the configured Cognito reviewer group is required');
  }
  return identity;
}
