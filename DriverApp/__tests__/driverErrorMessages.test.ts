import { driverErrorPresentation } from '../src/utils/driverErrorMessages';

test('explains the reported legacy ID rejection even when the old API used status 503', () => {
  const error = Object.assign(new Error('No se pudieron enviar tus datos de verificación: That ID number does not appear to be valid'), { code: 'STRIPE_VERIFICATION_FAILED', status: 503 });
  const result = driverErrorPresentation(error);
  expect(result.title).toBe('Revisa tu RFC');
  expect(result.message).toContain('13 caracteres');
  expect(result.message).toContain('soporte');
  expect(result.message).not.toContain('That ID');
});

test.each([
  ['id_number_invalid', 'Revisa tu RFC'],
  ['invalid_address_city_state_postal_code', 'Revisa tu domicilio'],
  ['invalid_phone_number', 'Revisa tu teléfono'],
  ['date_of_birth_invalid', 'Revisa tu fecha de nacimiento'],
  ['bank_account_unusable', 'Revisa tu CLABE'],
  ['card_declined', 'Revisa tu tarjeta'],
])('translates Stripe %s into a useful action', (stripeCode, title) => {
  expect(driverErrorPresentation({ code: 'STRIPE_VERIFICATION_FAILED', details: { stripeCode } }).title).toBe(title);
});

test('never exposes unexpected server or SDK errors', () => {
  const result = driverErrorPresentation(new Error('AccessDeniedException sk_live_SECRET https://internal.example user@example.test'));
  expect(result.message).toContain('contacta a soporte');
  expect(result.message).not.toMatch(/AccessDenied|sk_live|internal|user@/);
});

test('explains a backup-card account mismatch through a stable code', () => {
  const result = driverErrorPresentation({ code: 'STRIPE_BACKUP_ACCOUNT_MISMATCH' });
  expect(result.message).toContain('cuentas Stripe distintas');
  expect(result.message).toContain('soporte de GO DELUXE');
});

test('registration points to the field, while a saved-wallet problem points to support', () => {
  const error = { code: 'STRIPE_VERIFICATION_FAILED', details: { stripeCode: 'id_number_invalid' } };
  expect(driverErrorPresentation(error, 'registration').message).toContain('en el registro');
  expect(driverErrorPresentation(error).message).toContain('expediente');
});

test('a locally rejected saved RFC explains how to correct the existing record', () => {
  const result = driverErrorPresentation({ code: 'INVALID_FIELD', details: { field: 'rfc' } });
  expect(result.message).toContain('constancia del SAT');
  expect(result.message).toContain('soporte de GO DELUXE');
});
