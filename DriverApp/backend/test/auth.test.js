import assert from 'node:assert/strict';
import test from 'node:test';
import { requireDriverIdentity, requirePassengerIdentity } from '../src/auth.js';

const config = { issuer: 'https://issuer.example/pool', appClientIds: ['driver-client', 'driver-email-client'] };
const passengerConfig = { issuer: 'https://passenger.example/pool', appClientIds: ['passenger-client'], requiredGroup: 'Passenger' };
const event = claims => ({ requestContext: { authorizer: { jwt: { claims } } } });

test('passenger without groups still requires the configured issuer and client', () => {
  const auth = { ...passengerConfig, requiredGroup: null };
  const claims = { sub: 'passenger-sub', iss: auth.issuer, client_id: 'passenger-client', token_use: 'access' };
  assert.equal(requirePassengerIdentity(event(claims), auth).sub, 'passenger-sub');
  assert.throws(() => requirePassengerIdentity(event({ ...claims, client_id: 'driver-client' }), auth), error => error.code === 'AUTH_AUDIENCE_MISMATCH');
  assert.throws(() => requirePassengerIdentity(event({ ...claims, iss: 'https://other.example' }), auth), error => error.code === 'AUTH_ISSUER_MISMATCH');
});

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

test('accepts only a passenger-client JWT with the required passenger group', () => {
  const identity = requirePassengerIdentity(event({
    sub: 'passenger-sub', iss: passengerConfig.issuer, client_id: 'passenger-client', token_use: 'access',
    'cognito:groups': ['Passenger'],
  }), passengerConfig);
  assert.equal(identity.sub, 'passenger-sub');
  assert.throws(
    () => requirePassengerIdentity(event({
      sub: 'driver-sub', iss: config.issuer, client_id: 'driver-client', token_use: 'access',
    }), passengerConfig),
    error => error.code === 'AUTH_ISSUER_MISMATCH',
  );
  assert.throws(
    () => requirePassengerIdentity(event({
      sub: 'passenger-sub', iss: passengerConfig.issuer, client_id: 'passenger-client', token_use: 'access',
    }), passengerConfig),
    error => error.code === 'AUTH_GROUP_REQUIRED',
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
