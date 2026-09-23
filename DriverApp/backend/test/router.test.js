import assert from 'node:assert/strict';
import test from 'node:test';
import { createRouter } from '../src/router.js';

const authConfig = { issuer: 'https://issuer', appClientIds: ['driver'] };
const passengerAuthConfig = { issuer: 'https://passenger-issuer', appClientIds: ['passenger'], requiredGroup: 'Passenger' };
const base = (method, rawPath, body, queryStringParameters) => ({
  rawPath, body: body === undefined ? undefined : JSON.stringify(body), queryStringParameters,
  requestContext: { requestId: 'req-1', http: { method }, authorizer: { jwt: { claims: { sub: 'sub-1', iss: 'https://issuer', client_id: 'driver', token_use: 'access' } } } },
});
const command = body => ({ sessionId: 'device-a', sessionToken: 'secret-a', command: body });
const passengerBase = (method, rawPath, body) => ({
  rawPath, body: body === undefined ? undefined : JSON.stringify(body),
  requestContext: { requestId: 'req-passenger', http: { method }, authorizer: { jwt: { claims: {
    sub: 'passenger-sub', iss: 'https://passenger-issuer', client_id: 'passenger', token_use: 'access', 'cognito:groups': ['Passenger'],
  } } } },
});
const service = new Proxy({}, { get: (_, property) => property === 'executeWithDriverSession'
  ? async (_sub, envelope, execute) => execute(envelope.command)
  : async (...args) => ({ operation: String(property), args }) });
const router = createRouter({ service, authConfig, passengerAuthConfig });

test('dispatches strict driver routes with the authenticated sub', async () => {
  const response = await router(base('POST', '/driver/trips/order-1/claim', command({ carId: 'car-1', idempotencyKey: 'key-1' })));
  assert.equal(response.statusCode, 200);
  const payload = JSON.parse(response.body);
  assert.equal(payload.operation, 'claimTrip');
  assert.equal(payload.args[0], 'sub-1');
  assert.equal(payload.args[1], 'order-1');
});

test('dispatches saved INE command through the existing authenticated Stripe route', async () => {
  const response = await router(base('POST', '/driver/wallet/identity', command({
    saved: true, consent: true, idempotencyKey: 'identity-saved-1',
  })));
  assert.equal(response.statusCode, 200);
  const payload = JSON.parse(response.body);
  assert.equal(payload.operation, 'submitDriverIdentityDocument');
  assert.equal(payload.args[0], 'sub-1');
  assert.deepEqual(payload.args[1], { saved: true, idempotencyKey: 'identity-saved-1' });
});

test('serves nearby drivers publicly without requiring JWT claims', async () => {
  const request = base('GET', '/drivers/nearby', undefined, { lat: '21.5', lng: '-104.9', radius: '8', limit: '25' });
  delete request.requestContext.authorizer;

  const response = await router(request);
  const payload = JSON.parse(response.body);

  assert.equal(response.statusCode, 200);
  assert.equal(payload.operation, 'listNearbyDrivers');
  assert.deepEqual(payload.args, [{ latitude: 21.5, longitude: -104.9, radiusKm: 8, limit: 25 }]);
});

test('serves the passenger driver-rating GET only with the passenger JWT and without a driver session envelope', async () => {
  const read = await router(passengerBase('GET', '/passenger/trips/order-1/driver-rating'));
  const readPayload = JSON.parse(read.body);
  assert.equal(read.statusCode, 200);
  assert.equal(readPayload.operation, 'getPassengerDriverRating');
  assert.equal(readPayload.args[0].sub, 'passenger-sub');
  assert.equal(readPayload.args[1], 'order-1');

  const wrongClient = base('GET', '/passenger/trips/order-1/driver-rating');
  const rejected = await router(wrongClient);
  assert.equal(rejected.statusCode, 401);
  assert.equal(JSON.parse(rejected.body).error.code, 'AUTH_ISSUER_MISMATCH');

  const wrongMethod = await router(passengerBase('POST', '/passenger/trips/order-1/driver-rating'));
  assert.equal(wrongMethod.statusCode, 405);
});

test('returns from hosted Stripe onboarding through an exact app deep link', async () => {
  const response = await router(base('GET', '/driver/wallet/redirect', undefined, { status: 'success' }));
  assert.equal(response.statusCode, 302);
  assert.equal(response.headers.location, 'godeluxe://wallet/success');
  const invalid = await router(base('GET', '/driver/wallet/redirect', undefined, { status: 'unknown' }));
  assert.equal(invalid.statusCode, 400);
});

test('dispatches claim, validate, replacement heartbeat, and release session contracts', async () => {
  const body = { sessionId: 'device-a', sessionToken: 'secret-a', fcmToken: 'fcm-a' };
  const expected = [
    ['/driver/session/claim', 'claimDriverSession'],
    ['/driver/session/validate', 'touchDriverSession'],
    ['/driver/session/heartbeat', 'touchDriverSession'],
    ['/driver/session/release', 'releaseDriverSession'],
  ];

  for (const [path, operation] of expected) {
    const response = await router(base('POST', path, body));
    const payload = JSON.parse(response.body);
    assert.equal(response.statusCode, 200);
    assert.equal(payload.operation, operation);
    assert.equal(payload.args[0], 'sub-1');
    assert.deepEqual(payload.args[1], body);
  }
});

test('passes canonical availability and location shapes to the service', async () => {
  const availability = JSON.parse((await router(base('PUT', '/driver/availability', command({
    carId: 'car-1', isAvailable: true, latitude: 21.5, longitude: -104.9, heading: 45, idempotencyKey: 'available-1',
  })))).body);
  assert.deepEqual(availability.args[1], {
    carId: 'car-1', isAvailable: true, latitude: 21.5, longitude: -104.9, heading: 45, idempotencyKey: 'available-1',
  });

  const location = JSON.parse((await router(base('PUT', '/driver/location', command({
    carId: 'car-1', latitude: 21.51, longitude: -104.91, heading: 60, accuracy: 4,
    timestamp: '2026-01-01T00:00:00.000Z', idempotencyKey: 'location-1',
  })))).body);
  assert.deepEqual(location.args[1], {
    carId: 'car-1', latitude: 21.51, longitude: -104.91, heading: 60, accuracy: 4,
    timestamp: '2026-01-01T00:00:00.000Z', idempotencyKey: 'location-1',
  });
});

test('dispatches decline, history, feedback, and onboarding contracts', async () => {
  const cases = [
    base('POST', '/driver/offers/o-1/decline', command({ carId: 'c-1', idempotencyKey: 'k' })),
    base('GET', '/driver/trips/history', undefined, { limit: '10', fromDate: '2026-01-01T00:00:00.000Z' }),
    base('POST', '/driver/trips/o-1/passenger-feedback', command({ rating: 5, comment: 'Bien', idempotencyKey: 'k' })),
    base('POST', '/driver/wallet/onboarding-link', command({ returnUrl: 'https://driver.example/ok', refreshUrl: 'https://driver.example/retry', idempotencyKey: 'k' })),
    base('POST', '/driver/wallet/connect-session', command({ idempotencyKey: 'connect-session-1' })),
  ];
  for (const request of cases) assert.ok([200, 201].includes((await router(request)).statusCode));
});

test('dispatches native backup-card SetupIntent and confirmation routes', async () => {
  const setup = await router(base('POST', '/driver/wallet/backup-method/setup-intent', command({
    consentAccepted: true, idempotencyKey: 'backup-setup-1',
  })));
  assert.equal(setup.statusCode, 200);
  const setupPayload = JSON.parse(setup.body);
  assert.equal(setupPayload.operation, 'createBackupMethodSetupIntent');
  assert.deepEqual(setupPayload.args[1], { consentAccepted: true, idempotencyKey: 'backup-setup-1' });

  const confirm = await router(base('POST', '/driver/wallet/backup-method/setup-confirm', command({
    setupIntentId: 'seti_test_native', idempotencyKey: 'backup-confirm-1',
  })));
  assert.equal(confirm.statusCode, 200);
  const confirmPayload = JSON.parse(confirm.body);
  assert.equal(confirmPayload.operation, 'confirmBackupMethodSetupIntent');
  assert.deepEqual(confirmPayload.args[1], { setupIntentId: 'seti_test_native', idempotencyKey: 'backup-confirm-1' });
});

test('dispatches support messages with authenticated identity', async () => {
  const request = base('POST', '/driver/support/messages', command({
    content: 'cipher', iv: 'iv', clientMessageId: 'm-1', idempotencyKey: 'k-1',
  }));
  request.headers = { authorization: 'Bearer driver-jwt' };
  const response = await router(request);
  assert.equal(response.statusCode, 201);
  const payload = JSON.parse(response.body);
  assert.equal(payload.operation, 'sendSupportMessage');
  assert.equal(payload.args[0], 'sub-1');
  assert.deepEqual(payload.args[2], { bearerToken: 'Bearer driver-jwt' });
});

test('dispatches SOS through the authenticated driver identity only', async () => {
  const response = await router(base('POST', '/driver/emergency/sos', command({
    carId: 'car-1', orderId: 'order-1', latitude: 21.5, longitude: -104.9, idempotencyKey: 'sos-1',
  })));
  assert.equal(response.statusCode, 201);
  const payload = JSON.parse(response.body);
  assert.equal(payload.operation, 'createSOSAlert');
  assert.equal(payload.args[0], 'sub-1');
  assert.deepEqual(payload.args[1], {
    carId: 'car-1', orderId: 'order-1', latitude: 21.5, longitude: -104.9, idempotencyKey: 'sos-1',
  });

  const spoofed = await router(base('POST', '/driver/emergency/sos', command({
    carId: 'car-1', driverUserId: 'other-driver', idempotencyKey: 'sos-2',
  })));
  assert.equal(spoofed.statusCode, 400);
  assert.equal(JSON.parse(spoofed.body).error.code, 'UNEXPECTED_FIELDS');
});

test('dispatches participant-scoped trip and support message reads', async () => {
  const trip = await router(base('GET', '/driver/trips/order-1/messages', undefined, { limit: '20' }));
  const tripPayload = JSON.parse(trip.body);
  assert.equal(trip.statusCode, 200);
  assert.equal(tripPayload.operation, 'listMessages');
  assert.deepEqual(tripPayload.args, ['sub-1', 'order-1', { limit: 20 }]);

  const support = await router(base('GET', '/driver/support/messages', undefined, { limit: '20' }));
  const supportPayload = JSON.parse(support.body);
  assert.equal(support.statusCode, 200);
  assert.equal(supportPayload.operation, 'listSupportMessages');
  assert.equal(supportPayload.args[0], 'sub-1');
});

test('dispatches authenticated private profile reads and writes', async () => {
  const read = JSON.parse((await router(base('GET', '/driver/profile'))).body);
  assert.equal(read.operation, 'getDriverProfile');
  assert.equal(read.args[0], 'sub-1');

  const body = {
    phone: '+521234567890', firstName: 'Ada', lastName: 'Lovelace', city: 'Tepic',
    curp: 'LOAA000101HDFABC09', vehicleBrand: 'Tesla', vehicleModel: 'Model 3',
    vehicleYear: '2024', vehiclePlate: 'ABC1234', vehicleTier: 'Go Deluxe',
    licenseNumberText: 'LIC12345', autoColor: 'Negro', createdAt: '2026-01-01T00:00:00.000Z',
    financialProfile: { birthDate: '1990-01-01', rfc: 'LOAA900101AB1', addressLine1: 'Calle 1', addressLine2: '', state: 'Nayarit', postalCode: '63000' },
    stripeTermsVersion: 'connect-mx-2026-09-15',
    documents: {
      profilePhotoUri: 'protected/identity/providers/sub-1/profile.jpg',
      licensePhotoUri: 'private/identity/providers/sub-1/license.jpg',
      inePhotoUri: 'private/identity/providers/sub-1/ine.jpg',
      ineBackPhotoUri: 'private/identity/providers/sub-1/ine-back.jpg',
      circulationCardPhotoUri: 'private/identity/providers/sub-1/circulation.jpg',
    },
    idempotencyKey: 'profile-1',
  };
  const write = JSON.parse((await router(base('PUT', '/driver/profile', body))).body);
  assert.equal(write.operation, 'upsertDriverProfile');
  assert.equal(write.args[0], 'sub-1');
  assert.equal(write.args[1].curp, body.curp);
});

test('dispatches authenticated vehicle provisioning with no client identity field', async () => {
  const response = await router(base('PUT', '/driver/car', command({
    vehicleTier: 'Go Select', idempotencyKey: 'car-1', latitude: 21.5, longitude: -104.9,
  })));
  const payload = JSON.parse(response.body);
  assert.equal(response.statusCode, 200);
  assert.equal(payload.operation, 'provisionDriverCar');
  assert.equal(payload.args[0], 'sub-1');
  assert.deepEqual(payload.args[1], {
    vehicleTier: 'Go Select', idempotencyKey: 'car-1', latitude: 21.5, longitude: -104.9,
  });
});

test('dispatches onboarding with authenticated identity and a session envelope', async () => {
  const response = await router(base('POST', '/driver/onboarding', command({
    email: 'driver@example.com', idempotencyKey: 'onboarding-1',
  })));
  const payload = JSON.parse(response.body);
  assert.equal(response.statusCode, 200);
  assert.equal(payload.operation, 'completeDriverOnboarding');
  assert.equal(payload.args[0], 'sub-1');
  assert.equal(payload.args[1].sub, 'sub-1');
  assert.deepEqual(payload.args[2], { email: 'driver@example.com', idempotencyKey: 'onboarding-1' });
});

test('rejects wrong methods and non-exact paths', async () => {
  assert.equal((await router(base('DELETE', '/driver/offers'))).statusCode, 405);
  assert.equal((await router(base('GET', '/driver/offers/'))).statusCode, 400);
  assert.equal((await router(base('GET', '/driver/unknown'))).statusCode, 404);
});

test('rejects requests before dispatch when JWT claims are absent', async () => {
  const request = base('GET', '/driver/wallet');
  delete request.requestContext.authorizer;
  const response = await router(request);
  assert.equal(response.statusCode, 401);
  assert.equal(JSON.parse(response.body).error.code, 'AUTH_REQUIRED');
});
