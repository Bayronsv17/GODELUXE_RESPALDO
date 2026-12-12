export interface CountryPrefix {
  code: string;
  name: string;
  flag: string;
  prefix: string;
  maxDigits: number;
}

const COUNTRIES: CountryPrefix[] = [
  { code: 'MX', name: 'México', flag: '🇲🇽', prefix: '52', maxDigits: 10 },
  { code: 'AR', name: 'Argentina', flag: '🇦🇷', prefix: '54', maxDigits: 10 },
  { code: 'BO', name: 'Bolivia', flag: '🇧🇴', prefix: '591', maxDigits: 8 },
  { code: 'BR', name: 'Brasil', flag: '🇧🇷', prefix: '55', maxDigits: 11 },
  { code: 'CL', name: 'Chile', flag: '🇨🇱', prefix: '56', maxDigits: 9 },
  { code: 'CO', name: 'Colombia', flag: '🇨🇴', prefix: '57', maxDigits: 10 },
  { code: 'CR', name: 'Costa Rica', flag: '🇨🇷', prefix: '506', maxDigits: 8 },
  { code: 'CU', name: 'Cuba', flag: '🇨🇺', prefix: '53', maxDigits: 8 },
  { code: 'DO', name: 'República Dominicana', flag: '🇩🇴', prefix: '1', maxDigits: 10 },
  { code: 'EC', name: 'Ecuador', flag: '🇪🇨', prefix: '593', maxDigits: 9 },
  { code: 'SV', name: 'El Salvador', flag: '🇸🇻', prefix: '503', maxDigits: 8 },
  { code: 'GT', name: 'Guatemala', flag: '🇬🇹', prefix: '502', maxDigits: 8 },
  { code: 'HN', name: 'Honduras', flag: '🇭🇳', prefix: '504', maxDigits: 8 },
  { code: 'NI', name: 'Nicaragua', flag: '🇳🇮', prefix: '505', maxDigits: 8 },
  { code: 'PA', name: 'Panamá', flag: '🇵🇦', prefix: '507', maxDigits: 8 },
  { code: 'PY', name: 'Paraguay', flag: '🇵🇾', prefix: '595', maxDigits: 9 },
  { code: 'PE', name: 'Perú', flag: '🇵🇪', prefix: '51', maxDigits: 9 },
  { code: 'PR', name: 'Puerto Rico', flag: '🇵🇷', prefix: '1', maxDigits: 10 },
  { code: 'US', name: 'Estados Unidos', flag: '🇺🇸', prefix: '1', maxDigits: 10 },
  { code: 'UY', name: 'Uruguay', flag: '🇺🇾', prefix: '598', maxDigits: 8 },
  { code: 'VE', name: 'Venezuela', flag: '🇻🇪', prefix: '58', maxDigits: 10 },
  { code: 'ES', name: 'España', flag: '🇪🇸', prefix: '34', maxDigits: 9 },
];

export default COUNTRIES;

export const DEFAULT_COUNTRY = COUNTRIES[0];

export const findCountryByPrefix = (prefix: string): CountryPrefix | undefined =>
  COUNTRIES.find((c) => c.prefix === prefix);

export const findCountryByCode = (code: string): CountryPrefix | undefined =>
  COUNTRIES.find((c) => c.code === code);

export const buildE164 = (country: CountryPrefix, digits: string): string | null => {
  const cleaned = digits.replace(/\D/g, '');
  if (!cleaned) return null;
  return `+${country.prefix}${cleaned}`;
};
