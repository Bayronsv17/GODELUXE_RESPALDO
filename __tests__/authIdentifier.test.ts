import {
  getAuthIdentifierKind,
  isValidAuthIdentifier,
  normalizeAuthIdentifier,
  normalizeEmailAddress,
  normalizePhoneNumber,
} from '../src/utils/authIdentifier';

describe('authIdentifier utils', () => {
  it('normaliza correos a minúsculas y sin espacios', () => {
    expect(normalizeEmailAddress('  USER@Example.COM  ')).toBe('user@example.com');
    expect(normalizeAuthIdentifier('  USER@Example.COM  ')).toBe('user@example.com');
  });

  it('normaliza teléfonos locales de México a E.164', () => {
    expect(normalizePhoneNumber('3111234567')).toBe('+523111234567');
    expect(normalizeAuthIdentifier('3111234567')).toBe('+523111234567');
  });

  it('acepta teléfonos internacionales con formato libre', () => {
    expect(normalizePhoneNumber('+52 311-123-4567')).toBe('+523111234567');
    expect(normalizePhoneNumber('15551234567')).toBe('+15551234567');
  });

  it('identifica el tipo correcto de identificador', () => {
    expect(getAuthIdentifierKind('user@example.com')).toBe('email');
    expect(getAuthIdentifierKind('3111234567')).toBe('phone');
  });

  it('rechaza identificadores inválidos', () => {
    expect(normalizePhoneNumber('12345')).toBeNull();
    expect(normalizeAuthIdentifier('usuario-invalido')).toBeNull();
    expect(isValidAuthIdentifier('usuario-invalido')).toBe(false);
  });
});
