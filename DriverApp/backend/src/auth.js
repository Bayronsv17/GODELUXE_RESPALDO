import { unauthorized } from './errors.js';

const normalizeAudience = claims => {
  const values = [];
  const aud = claims?.aud;
  if (Array.isArray(aud)) values.push(...aud);
  else if (typeof aud === 'string') values.push(...aud.split(' '));
  if (typeof claims?.client_id === 'string') values.push(claims.client_id);
  return new Set(values.filter(Boolean));
};

const normalizeGroups = claims => {
  const raw = claims?.['cognito:groups'];
  if (Array.isArray(raw)) return new Set(raw.filter(group => typeof group === 'string' && group.trim()));
  if (typeof raw === 'string' && raw.trim()) return new Set(raw.split(',').map(group => group.trim()).filter(Boolean));
  return new Set();
};

/** Extracts a stable Cognito identity only from an API Gateway JWT authorizer. */
function requireCognitoIdentity(event, authConfig) {
  const claims = event?.requestContext?.authorizer?.jwt?.claims;
  if (!claims || typeof claims !== 'object') {
    throw unauthorized('AUTH_REQUIRED', 'A validated Cognito JWT is required');
  }
  if (typeof claims.sub !== 'string' || claims.sub.trim() === '') {
    throw unauthorized('AUTH_SUB_MISSING', 'The Cognito token does not contain a stable subject');
  }
  if (claims.iss !== authConfig.issuer) {
    throw unauthorized('AUTH_ISSUER_MISMATCH', 'The token issuer is not accepted');
  }
  const audiences = normalizeAudience(claims);
  if (!authConfig.appClientIds.some(clientId => audiences.has(clientId))) {
    throw unauthorized('AUTH_AUDIENCE_MISMATCH', 'The token audience is not accepted');
  }
  if (claims.token_use && claims.token_use !== 'access' && claims.token_use !== 'id') {
    throw unauthorized('AUTH_TOKEN_USE_INVALID', 'The Cognito token type is not accepted');
  }
  if (authConfig.requiredGroup && !normalizeGroups(claims).has(authConfig.requiredGroup)) {
    throw unauthorized('AUTH_GROUP_REQUIRED', 'The token is not authorized for this role');
  }
  return Object.freeze({
    sub: claims.sub,
    username: typeof claims.username === 'string'
      ? claims.username
      : typeof claims['cognito:username'] === 'string'
        ? claims['cognito:username']
        : null,
    ...(typeof claims.email === 'string' && claims.email.trim()
      ? { email: claims.email.trim().toLowerCase() }
      : {}),
  });
}

export function requireDriverIdentity(event, authConfig) {
  return requireCognitoIdentity(event, authConfig);
}

export function requirePassengerIdentity(event, authConfig) {
  return requireCognitoIdentity(event, authConfig);
}
