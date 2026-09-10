import assert from 'node:assert/strict';
import test from 'node:test';
import { requireDriverIdentity } from '../src/auth.js';

const config = { issuer: 'https://issuer.example/pool', appClientIds: ['driver-client', 'driver-email-client'] };
const event = claims => ({ requestContext: { authorizer: { jwt: { claims } } } });

test('extracts Cognito sub from an API Gateway validated access token', () => {
  const identity = requireDriverIdentity(event({ sub: 'driver-sub', iss: config.issuer, client_id: 'driver-client', token_use: 'access' }), config);
  assert.deepEqual(identity, { sub: 'driver-sub', username: null });
});

test('accepts an id-token aud from an explicitly configured driver client', () => {
  const identity = requireDriverIdentity(event({ sub: 'driver-sub', iss: config.issuer, aud: 'driver-email-client', token_use: 'id' }), config);
  assert.equal(identity.sub, 'driver-sub');
});

test('rejects the passenger mobile client on driver-only routes', () => {
  assert.throws(
    () => requireDriverIdentity(event({ sub: 'passenger-sub', iss: config.issuer, aud: 'passenger-client', token_use: 'id' }), config),
    error => error.code === 'AUTH_AUDIENCE_MISMATCH',
  );
});

for (const [name, claims, code] of [
  ['missing authorizer', null, 'AUTH_REQUIRED'],
  ['missing sub', { iss: config.issuer, client_id: 'driver-client' }, 'AUTH_SUB_MISSING'],
  ['wrong issuer', { sub: 'x', iss: 'https://attacker.example', client_id: 'driver-client' }, 'AUTH_ISSUER_MISMATCH'],
  ['wrong client', { sub: 'x', iss: config.issuer, client_id: 'other-client' }, 'AUTH_AUDIENCE_MISMATCH'],
]) {
  test(`rejects ${name}`, () => {
    assert.throws(() => requireDriverIdentity(event(claims), config), error => error.code === code && error.statusCode === 401);
  });
}
