import { isValidCurp } from '../../backend/src/validation/mexican-identity';

export const VEHICLE_YEARS = Array.from({ length: 48 }, (_, index) => String(2027 - index));

const rules = {
  cellphone: { min: 10, max: 10, pattern: /^[0-9]+$/, characters: 'digits', hint: 'phone' },
  firstName: { min: 1, max: 100, pattern: /^[\p{L} ]+$/u, characters: 'letters', hint: 'name' },
  lastName: { min: 1, max: 100, pattern: /^[\p{L} ]+$/u, characters: 'letters', hint: 'name' },
  city: { min: 3, max: 60, pattern: /^[\p{L} ]+$/u, characters: 'letters', hint: 'city' },
  curp: { min: 18, max: 18, pattern: /^[A-Z0-9]+$/i, characters: 'alphanumeric', hint: 'curp' },
  vehicleBrand: { min: 2, max: 60, pattern: /^[\p{L}0-9 -]+$/u, characters: 'vehicle', hint: 'vehicle' },
  vehicleModel: { min: 2, max: 60, pattern: /^[\p{L}0-9 -]+$/u, characters: 'vehicle', hint: 'vehicle' },
  vehicleYear: { min: 4, max: 4, pattern: /^[0-9]+$/, characters: 'digits', hint: 'year' },
  vehiclePlate: { min: 6, max: 10, pattern: /^[A-Z0-9]+$/i, characters: 'alphanumeric', hint: 'plate' },
  licenseNumberText: { min: 5, max: 100, pattern: /^[A-Z0-9-]+$/i, characters: 'license', hint: 'license' },
  autoColor: { min: 1, max: 80, pattern: /^[\p{L} ]+$/u, characters: 'letters', hint: 'color' },
} as const;

export type RegistrationFieldName = keyof typeof rules;
export interface RegistrationIssue { key: string; values?: { min?: number; max?: number; count?: number } }

export function registrationHint(field: RegistrationFieldName): RegistrationIssue {
  const rule = rules[field];
  return { key: `registration.validation.hints.${rule.hint}`, values: { min: rule.min, max: rule.max } };
}

/** Returns the same reason used by both the field and the step's Continue gate. */
export function validateRegistrationField(field: RegistrationFieldName, raw: string): RegistrationIssue | null {
  const value = raw.trim().normalize('NFC');
  const rule = rules[field];
  if (!value) return { key: 'registration.validation.required' };
  if (!rule.pattern.test(value)) return { key: `registration.validation.characters.${rule.characters}` };
  if (rule.min === rule.max && value.length !== rule.min) {
    return { key: 'registration.validation.exactLength', values: { count: rule.min } };
  }
  if (value.length < rule.min) return { key: 'registration.validation.tooShort', values: { min: rule.min } };
  if (value.length > rule.max) return { key: 'registration.validation.tooLong', values: { max: rule.max } };
  if (field === 'curp' && !isValidCurp(value)) {
    return { key: 'registration.validation.curpFormat' };
  }
  if (field === 'vehicleYear' && !VEHICLE_YEARS.includes(value)) return { key: 'registration.validation.yearRange' };
  return null;
}
