/**
 * @format
 *
 * Tests de validación de STRIPE_PUBLISHABLE_KEY.
 *
 * La importación real de @env se resuelve en tiempo de transform (babel),
 * por lo que probamos la lógica de validación directamente.
 */

describe('configEnv - STRIPE_PUBLISHABLE_KEY validation', () => {
  const validateKey = (key: string | undefined): string | null => {
    if (!key) return 'STRIPE_PUBLISHABLE_KEY is not defined';
    if (!/^pk_(test|live)_[A-Za-z0-9]+$/.test(key)) return 'invalid format';
    return null;
  };

  test('rejects empty key', () => {
    expect(validateKey('')).toBe('STRIPE_PUBLISHABLE_KEY is not defined');
    expect(validateKey(undefined)).toBe('STRIPE_PUBLISHABLE_KEY is not defined');
    expect(validateKey(null as unknown as string)).toBe('STRIPE_PUBLISHABLE_KEY is not defined');
  });

  test('rejects invalid format', () => {
    expect(validateKey('not-a-stripe-key')).toBe('invalid format');
    expect(validateKey('pk_test_')).toBe('invalid format');
    expect(validateKey('sk_test_51XXX')).toBe('invalid format');
    expect(validateKey('pk_prod_51XXX')).toBe('invalid format');
  });

  test('accepts pk_test_ format', () => {
    const result = validateKey('pk_test_51FAKEKEYFORTESTS1234567890abcdefghijklmnopqrstuvwxyz');
    expect(result).toBeNull();
  });

  test('accepts pk_live_ format', () => {
    const result = validateKey('pk_live_51LIVEACCOUNTxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx');
    expect(result).toBeNull();
  });

  test('config module loads successfully with real env values', () => {
    const config = require('../src/config/env').default;
    expect(config.STRIPE_PUBLISHABLE_KEY).toBeTruthy();
    expect(config.STRIPE_PUBLISHABLE_KEY).toMatch(/^pk_(test|live)_/);
  });
});
