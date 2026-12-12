/**
 * @format
 *
 * Test de la lógica de detección de mismatch entre la clave publishable
 * del cliente y la secret key del backend.
 *
 * Esta lógica replica el comportamiento de:
 *   - extractStripeAccountPrefix (handler.ts)
 *   - extractPkAccountPrefix (useSetupPaymentSheet.ts / usePaymentSheet.ts)
 */

const extractPkAccountPrefix = (pk: string): string | null => {
  const match = pk.match(/^pk_(?:test|live)_(51[A-Za-z0-9]+)/);
  return match ? match[1] : null;
};

const extractSkAccountPrefix = (sk: string): string | null => {
  const match = sk.match(/^sk_(?:test|live)_(51[A-Za-z0-9]+)/);
  return match ? match[1] : null;
};

const detectMismatch = (
  serverAccountHint: string | null | undefined,
  clientPublishableKey: string,
): boolean => {
  if (!serverAccountHint || !clientPublishableKey) return false;
  const clientPrefix = extractPkAccountPrefix(clientPublishableKey);
  if (!clientPrefix) return false;
  return serverAccountHint !== clientPrefix;
};

const SAME_ACCOUNT_PK = 'pk_test_51FAKEKEYFORTESTS1234567890abcdefghijklmnopqrstuvwxyz';
const SAME_ACCOUNT_SK = 'sk_test_51FAKEKEYFORTESTS1234567890abcdefghijklmnopqrstuvwxyz';
const DIFFERENT_ACCOUNT_PK = 'pk_test_51DIFFERENTFAKEKEY1234567890abcdefghijklmnopqrstuv';

describe('extractPkAccountPrefix', () => {
  test('extracts account prefix from pk_test_ key', () => {
    const prefix = extractPkAccountPrefix(SAME_ACCOUNT_PK);
    expect(prefix).toBe('51FAKEKEYFORTESTS1234567890abcdefghijklmnopqrstuvwxyz');
  });

  test('extracts account prefix from pk_live_ key', () => {
    const prefix = extractPkAccountPrefix('pk_live_51LIVEACCOUNTxxxxxxxxxxxx');
    expect(prefix).toBe('51LIVEACCOUNTxxxxxxxxxxxx');
  });

  test('returns null for invalid key', () => {
    expect(extractPkAccountPrefix('')).toBeNull();
    expect(extractPkAccountPrefix('invalid')).toBeNull();
    expect(extractPkAccountPrefix('pk_test_')).toBeNull();
  });
});

describe('extractSkAccountPrefix', () => {
  test('extracts account prefix from sk_test_ key', () => {
    const prefix = extractSkAccountPrefix(SAME_ACCOUNT_SK);
    expect(prefix).toBe('51FAKEKEYFORTESTS1234567890abcdefghijklmnopqrstuvwxyz');
  });
});

describe('detectMismatch', () => {
  test('returns false when accounts match', () => {
    const serverHint = extractSkAccountPrefix(SAME_ACCOUNT_SK);
    const mismatched = detectMismatch(serverHint, SAME_ACCOUNT_PK);
    expect(mismatched).toBe(false);
  });

  test('returns true when accounts differ', () => {
    const serverHint = extractSkAccountPrefix(SAME_ACCOUNT_SK);
    const mismatched = detectMismatch(serverHint, DIFFERENT_ACCOUNT_PK);
    expect(mismatched).toBe(true);
  });

  test('returns false when server hint is missing', () => {
    expect(detectMismatch(null, SAME_ACCOUNT_PK)).toBe(false);
    expect(detectMismatch(undefined, SAME_ACCOUNT_PK)).toBe(false);
  });

  test('returns false when client pk is empty', () => {
    const serverHint = extractSkAccountPrefix(SAME_ACCOUNT_SK);
    expect(detectMismatch(serverHint, '')).toBe(false);
  });
});
