export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const E164_PHONE_REGEX = /^\+[1-9]\d{9,14}$/;
const LOCAL_MX_PHONE_REGEX = /^\d{10}$/;
const DEFAULT_COUNTRY_CODE = '+52';

export type AuthIdentifierKind = 'email' | 'phone';

export const isValidE164 = (value: string): boolean => E164_PHONE_REGEX.test(value);

export const normalizePhoneWithCountry = (
  prefix: string,
  digits: string,
): string | null => {
  const cleaned = digits.replace(/\D/g, '');
  if (!cleaned) return null;
  const e164 = `+${prefix}${cleaned}`;
  return isValidE164(e164) ? e164 : null;
};

const sanitizeInput = (value: string): string => value.trim();

const sanitizePhoneDigits = (value: string): string => value.replace(/\D/g, '');

export const normalizeEmailAddress = (value: string): string | null => {
  const normalizedValue = sanitizeInput(value).toLowerCase();
  return EMAIL_REGEX.test(normalizedValue) ? normalizedValue : null;
};

export const isEmailIdentifier = (value: string): boolean => {
  return normalizeEmailAddress(value) !== null;
};

export const normalizePhoneNumber = (value: string): string | null => {
  const trimmedValue = sanitizeInput(value);
  if (!trimmedValue) {
    return null;
  }

  const digits = sanitizePhoneDigits(trimmedValue);
  if (!digits) {
    return null;
  }

  if (trimmedValue.startsWith('+')) {
    const normalizedWithPlus = `+${digits}`;
    return E164_PHONE_REGEX.test(normalizedWithPlus) ? normalizedWithPlus : null;
  }

  if (LOCAL_MX_PHONE_REGEX.test(digits)) {
    return `${DEFAULT_COUNTRY_CODE}${digits}`;
  }

  const normalizedInternational = `+${digits}`;
  return E164_PHONE_REGEX.test(normalizedInternational)
    ? normalizedInternational
    : null;
};

export const normalizeAuthIdentifier = (value: string): string | null => {
  return normalizeEmailAddress(value) ?? normalizePhoneNumber(value);
};

export const isValidAuthIdentifier = (value: string): boolean => {
  return normalizeAuthIdentifier(value) !== null;
};

export const getAuthIdentifierKind = (
  value: string,
): AuthIdentifierKind | null => {
  if (isEmailIdentifier(value)) {
    return 'email';
  }

  if (normalizePhoneNumber(value)) {
    return 'phone';
  }

  return null;
};
