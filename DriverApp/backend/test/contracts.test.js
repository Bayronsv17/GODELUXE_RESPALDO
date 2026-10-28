import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAvailabilityBody, parseBackupMethodSetupConfirmBody, parseBackupMethodSetupIntentBody, parseConnectSessionBody, parseDriverCarProvisionBody, parseDriverCommandBody, parseDriverOnboardingBody, parseDriverProfileBody, parseIdentityDocumentBody, parseLocationBody, parseOffersQuery, parseOnboardingLinkBody, parseSessionBody, parseSOSBody, parseTransitionBody, parseWalletQuery } from '../src/contracts.js';

test('saved identity command selects stored photos and still requires consent', () => {
  assert.deepEqual(parseIdentityDocumentBody({ saved: true, consent: true, idempotencyKey: 'identity-1' }),
    { saved: true, idempotencyKey: 'identity-1' });
  assert.throws(() => parseIdentityDocumentBody({ saved: true, idempotencyKey: 'identity-1' }), error => error.code === 'IDENTITY_CONSENT_REQUIRED');
  assert.throws(() => parseIdentityDocumentBody({ saved: true, front: 'abc', consent: true, idempotencyKey: 'identity-1' }), error => error.code === 'INVALID_FIELD');
});

test('requires both valid coordinates for a location update', () => {
  assert.throws(() => parseLocationBody({ carId: 'c', latitude: 20, timestamp: new Date().toISOString(), idempotencyKey: 'k' }), error => error.code === 'INCOMPLETE_LOCATION');
  assert.throws(() => parseLocationBody({ carId: 'c', latitude: 91, longitude: -104, timestamp: new Date().toISOString(), idempotencyKey: 'k' }), error => error.code === 'INVALID_FIELD');
});

test('availability cannot silently discard a heading without coordinates', () => {
  assert.throws(
    () => parseAvailabilityBody({ carId: 'c', isAvailable: true, heading: 90, idempotencyKey: 'k' }),
    error => error.code === 'LOCATION_REQUIRED',
  );
  assert.deepEqual(
    parseAvailabilityBody({ carId: 'c', isAvailable: true, latitude: 21.5, longitude: -104.9, heading: 90, idempotencyKey: 'k' }),
    { carId: 'c', isAvailable: true, latitude: 21.5, longitude: -104.9, heading: 90, idempotencyKey: 'k' },
  );
});

test('SOS accepts only vehicle, optional trip/location, and idempotency data', () => {
  assert.deepEqual(parseSOSBody({
    carId: 'car-1', orderId: 'order-1', latitude: 21.5, longitude: -104.9, idempotencyKey: 'sos-1',
  }), {
    carId: 'car-1', orderId: 'order-1', latitude: 21.5, longitude: -104.9, idempotencyKey: 'sos-1',
  });
  assert.throws(
    () => parseSOSBody({ carId: 'car-1', latitude: 21.5, idempotencyKey: 'sos-1' }),
    error => error.code === 'INCOMPLETE_LOCATION',
  );
  assert.throws(
    () => parseSOSBody({ carId: 'car-1', driverUserId: 'attacker-selected', idempotencyKey: 'sos-1' }),
    error => error.code === 'UNEXPECTED_FIELDS',
  );
});

test('session release accepts only an optional canonical car identifier', () => {
  assert.deepEqual(
    parseSessionBody({ sessionId: 'session-1', sessionToken: 'secret-1', carId: 'car-1' }),
    { sessionId: 'session-1', sessionToken: 'secret-1', fcmToken: undefined, carId: 'car-1' },
  );
  assert.throws(
    () => parseSessionBody({ sessionId: 'session-1', sessionToken: 'secret-1', carId: 'car-1', force: true }),
    error => error.code === 'UNEXPECTED_FIELDS',
  );
});

test('driver car provisioning accepts only tier, optional coordinates, and idempotency', () => {
  assert.deepEqual(parseDriverCarProvisionBody({ vehicleTier: 'Go Select', idempotencyKey: 'car-1' }), {
    vehicleTier: 'Go Select', latitude: undefined, longitude: undefined, idempotencyKey: 'car-1',
  });
  assert.throws(
    () => parseDriverCarProvisionBody({ vehicleTier: 'Go Select', latitude: 21.5, idempotencyKey: 'car-1' }),
    error => error.code === 'INCOMPLETE_LOCATION',
  );
});

test('driver command envelope binds every mutation to a device session', () => {
  assert.deepEqual(parseDriverCommandBody({
    sessionId: 'device-1', sessionToken: 'secret-1',
    command: { carId: 'car-1', isAvailable: false, idempotencyKey: 'availability-1' },
  }, parseAvailabilityBody), {
    sessionId: 'device-1', sessionToken: 'secret-1',
    command: {
      carId: 'car-1', isAvailable: false, latitude: undefined,
      longitude: undefined, heading: undefined, idempotencyKey: 'availability-1',
    },
  });
});

test('driver onboarding accepts only email and idempotency', () => {
  assert.deepEqual(parseDriverOnboardingBody({ email: 'DRIVER@EXAMPLE.COM', idempotencyKey: 'onboarding-1' }), {
    email: 'driver@example.com', idempotencyKey: 'onboarding-1',
  });
  assert.throws(
    () => parseDriverOnboardingBody({ email: 'invalid', idempotencyKey: 'onboarding-1' }),
    error => error.code === 'INVALID_FIELD',
  );
});

test('rejects terminal shortcuts and unexpected fields', () => {
  assert.throws(() => parseTransitionBody({ carId: 'c', toStatus: 'ACCEPTED', idempotencyKey: 'k' }), error => error.code === 'INVALID_TRANSITION_TARGET');
  assert.throws(() => parseTransitionBody({ carId: 'c', toStatus: 'ARRIVED', idempotencyKey: 'k', admin: true }), error => error.code === 'UNEXPECTED_FIELDS');
});

test('onboarding redirects must be absolute https URLs', () => {
  assert.throws(() => parseOnboardingLinkBody({ returnUrl: 'godeluxe://return', refreshUrl: 'https://driver.example/refresh', idempotencyKey: 'k' }), error => error.code === 'INVALID_FIELD');
});

test('embedded Connect sessions require only a bounded idempotency key', () => {
  assert.deepEqual(parseConnectSessionBody({ idempotencyKey: 'connect-session-1' }), { idempotencyKey: 'connect-session-1' });
  assert.throws(() => parseConnectSessionBody({}), error => error.code === 'INVALID_FIELD');
  assert.throws(() => parseConnectSessionBody({ idempotencyKey: 'k', accountId: 'acct_attacker' }), error => error.code === 'UNEXPECTED_FIELDS');
});

test('native backup-card setup accepts consent and only Stripe identifiers', () => {
  assert.deepEqual(parseBackupMethodSetupIntentBody({ consentAccepted: true, idempotencyKey: 'backup-setup-1' }), {
    consentAccepted: true, idempotencyKey: 'backup-setup-1',
  });
  assert.throws(() => parseBackupMethodSetupIntentBody({ consentAccepted: false, idempotencyKey: 'backup-setup-1' }), error => error.code === 'BACKUP_CONSENT_REQUIRED');
  assert.deepEqual(parseBackupMethodSetupConfirmBody({ setupIntentId: 'seti_test_native', idempotencyKey: 'backup-confirm-1' }), {
    setupIntentId: 'seti_test_native', idempotencyKey: 'backup-confirm-1',
  });
  assert.throws(() => parseBackupMethodSetupConfirmBody({ setupIntentId: 'cs_test_checkout', idempotencyKey: 'backup-confirm-1' }), error => error.code === 'INVALID_FIELD');
  assert.throws(() => parseBackupMethodSetupConfirmBody({ setupIntentId: 'seti_test_native', idempotencyKey: 'backup-confirm-1', clientSecret: 'secret' }), error => error.code === 'UNEXPECTED_FIELDS');
  assert.throws(() => parseBackupMethodSetupConfirmBody({ setupIntentId: 'seti_test_native_secret_abc123', idempotencyKey: 'backup-confirm-1' }), error => error.code === 'INVALID_FIELD');
});

test('wallet Stripe refresh is explicit and rejects ambiguous query values', () => {
  assert.deepEqual(parseWalletQuery({}), { refreshStripe: false });
  assert.deepEqual(parseWalletQuery({ refreshStripe: 'true' }), { refreshStripe: true });
  assert.throws(() => parseWalletQuery({ refreshStripe: '1' }), error => error.code === 'INVALID_FIELD');
  assert.throws(() => parseWalletQuery({ refreshStripe: 'true', extra: 'x' }), error => error.code === 'UNEXPECTED_FIELDS');
});

test('offer discovery requires the owned car identifier', () => {
  assert.throws(() => parseOffersQuery({ vehicleTier: 'Go Select' }), error => error.code === 'INVALID_FIELD');
  assert.deepEqual(parseOffersQuery({ carId: 'car-1', vehicleTier: 'Go Select', limit: '10' }), {
    carId: 'car-1', vehicleTier: 'Go Select', lat: undefined, lng: undefined, limit: 10, nextToken: undefined,
  });
});

test('private driver profile rejects public or foreign regulatory documents', () => {
  const profile = {
    phone: '+521234567890', firstName: 'Ada', lastName: 'Lovelace', city: 'Tepic',
    financialProfile: { birthDate: '2000-01-01', rfc: 'LOAA000101AB2', addressLine1: 'Calle 1', addressLine2: '', state: 'Nayarit', postalCode: '63000' }, stripeTermsVersion: 'connect-mx-2026-09-15',
    curp: 'LOAA000101HDFLBSA4', vehicleBrand: 'Tesla', vehicleModel: 'Model 3',
    vehicleYear: '2024', vehiclePlate: 'ABC1234', vehicleTier: 'Go Deluxe',
    licenseNumberText: 'LIC12345', autoColor: 'Negro', createdAt: '2026-01-01T00:00:00.000Z',
    documents: {
      profilePhotoUri: 'protected/identity/providers/driver-1/profile.jpg',
      licensePhotoUri: 'private/identity/providers/driver-1/license.jpg',
      inePhotoUri: 'private/identity/providers/driver-1/ine.jpg',
      ineBackPhotoUri: 'private/identity/providers/driver-1/ine-back.jpg',
      circulationCardPhotoUri: 'private/identity/providers/driver-1/circulation.jpg',
    },
    idempotencyKey: 'profile-1',
  };
  assert.equal(parseDriverProfileBody(profile).curp, profile.curp);
  const { ineBackPhotoUri, ...fourDocuments } = profile.documents;
  assert.throws(
    () => parseDriverProfileBody({ ...profile, documents: fourDocuments }),
    error => error.code === 'INVALID_FIELD',
  );
  assert.throws(
    () => parseDriverProfileBody({ ...profile, documents: { ...profile.documents, ineBackPhotoUri: profile.documents.inePhotoUri } }),
    error => error.code === 'INVALID_FIELD',
  );
  assert.throws(
    () => parseDriverProfileBody({ ...profile, documents: { ...profile.documents, inePhotoUri: 'public/ine.jpg' } }),
    error => error.code === 'INVALID_FIELD',
  );
});
