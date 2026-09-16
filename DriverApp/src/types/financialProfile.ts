export interface FinancialProfile {
  birthDate: string;
  rfc: string;
  addressLine1: string;
  addressLine2: string;
  state: string;
  postalCode: string;
}
export const emptyFinancialProfile = (): FinancialProfile => ({ birthDate: '', rfc: '', addressLine1: '', addressLine2: '', state: '', postalCode: '' });
export function isFinancialProfileComplete(value: FinancialProfile): boolean {
  const date = new Date(`${value.birthDate}T00:00:00Z`);
  const today = new Date();
  const adult = new Date(Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate()));
  return /^\d{4}-\d{2}-\d{2}$/.test(value.birthDate) && Number.isFinite(date.getTime())
    && date.toISOString().slice(0, 10) === value.birthDate && date <= adult && date.getUTCFullYear() >= 1900
    && /^[A-ZÑ&]{4}\d{6}[A-Z0-9]{3}$/.test(value.rfc.toUpperCase())
    && Boolean(value.addressLine1.trim()) && Boolean(value.state.trim()) && /^\d{5}$/.test(value.postalCode);
}
