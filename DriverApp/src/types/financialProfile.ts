import { financialProfileIssues as identityIssues } from '../../backend/src/validation/mexican-identity';
import { postalAddressIssues } from '../utils/mexicanPostalAddress';
export { normalizeRfc } from '../../backend/src/validation/mexican-identity';

export interface FinancialProfile {
  birthDate: string;
  rfc: string;
  addressLine1: string;
  addressLine2: string;
  state: string;
  postalCode: string;
}
export const emptyFinancialProfile = (): FinancialProfile => ({
  birthDate: '',
  rfc: '',
  addressLine1: '',
  addressLine2: '',
  state: '',
  postalCode: '',
});
export function readFinancialProfile(value: unknown): FinancialProfile {
  const profile = emptyFinancialProfile();
  if (!value || typeof value !== 'object') return profile;
  for (const field of Object.keys(profile) as (keyof FinancialProfile)[]) {
    const content = (value as Record<string, unknown>)[field];
    if (typeof content === 'string') profile[field] = content;
  }
  return profile;
}
export function financialProfileIssues(
  value: FinancialProfile,
  context: { curp?: string; city?: string } = {},
) {
  return {
    ...identityIssues(value, context),
    ...postalAddressIssues(value, context.city),
  };
}
export function isFinancialProfileComplete(
  value: FinancialProfile,
  curp?: string,
  city?: string,
): boolean {
  return (
    Object.keys(financialProfileIssues(value, { curp, city })).length === 0
  );
}
