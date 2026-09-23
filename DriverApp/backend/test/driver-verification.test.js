import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFinancialProfile, driverAccountForm, STRIPE_AGREEMENT_VERSION } from '../src/stripe/driver-verification.js';
import { parseDriverProfileBody } from '../src/contracts.js';
import { buildDriverProfilePlan } from '../src/transaction-plans.js';

const financialProfile = { birthDate: '1990-01-01', rfc: 'GARC900101AB1', addressLine1: 'Calle 1', addressLine2: '', state: 'Nayarit', postalCode: '63000' };
const input = { phone: '+523111234567', firstName: 'Ana', lastName: 'Garcia', city: 'Tepic', curp: 'GARC900101MNTABC09', vehicleBrand: 'Ford', vehicleModel: 'Focus', vehicleYear: '2024', vehiclePlate: 'ABC1234', vehicleTier: 'Go Taxi', licenseNumberText: 'LIC12345', autoColor: 'Blanco', createdAt: '2026-01-01T00:00:00Z', idempotencyKey: 'profile-1', financialProfile, stripeTermsVersion: STRIPE_AGREEMENT_VERSION,
  documents: { profilePhotoUri: 'protected/id/providers/driver-1/profile.jpg', inePhotoUri: 'private/id/providers/driver-1/ine.jpg', ineBackPhotoUri: 'private/id/providers/driver-1/ine-back.jpg', licensePhotoUri: 'private/id/providers/driver-1/license.jpg', circulationCardPhotoUri: 'private/id/providers/driver-1/circulation.jpg' } };
test('registration requires the current agreement and validates new fields server-side', () => {
  assert.deepEqual(parseDriverProfileBody(input).financialProfile, financialProfile);
  assert.throws(() => parseDriverProfileBody({ ...input, stripeTermsVersion: undefined }), error => error.code === 'STRIPE_AGREEMENT_REQUIRED');
  for (const patch of [{ birthDate: '2000-02-31' }, { birthDate: '2020-01-01' }, { rfc: input.curp }, { postalCode: '6300' }]) assert.throws(() => parseFinancialProfile({ ...financialProfile, ...patch }));
});
test('registration stores acceptance privately and does not return it in the response', () => {
  const acceptance = { date: 1700000000, ip: '192.0.2.10', version: STRIPE_AGREEMENT_VERSION };
  const plan = buildDriverProfilePlan({ tables: { profile: 'profiles', idempotency: 'idempotency', audit: 'audit' }, driverSub: 'driver-1', input: { ...input, stripeAgreementAcceptance: acceptance }, idempotencyKey: 'profile-1', now: '2026-01-01T00:00:00Z' });
  assert.deepEqual(plan.transactItems[1].Put.Item.stripeAgreementAcceptance, acceptance);
  assert.deepEqual(plan.transactItems[1].Put.Item.financialProfile, financialProfile);
  assert.equal(plan.result.profile.stripeAgreementAcceptance, undefined);
});
test('API mapping reuses registration and sends the actual public service URL', () => {
  const form = driverAccountForm({ driverSub: 'driver-1', email: 'driver@example.test', profile: input, businessUrl: 'https://godeluxn.com/' });
  assert.equal(form.get('business_profile[url]'), 'https://godeluxn.com/');
  assert.equal(form.get('individual[id_number]'), financialProfile.rfc);
  assert.equal(form.get('individual[phone]'), input.phone);
  assert.equal(form.has('tos_acceptance[ip]'), false);
});
