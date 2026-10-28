import { City } from 'country-state-city';
export { isValidCurp } from '../../backend/src/validation/mexican-identity';

export const normalizeText = (value: string) => value.trim().toLowerCase();

let _mexicoCitiesCache: string[] | null = null;
export const getMexicoCities = (): string[] => {
    if (_mexicoCitiesCache) return _mexicoCitiesCache;
    _mexicoCitiesCache = Array.from(
        new Set(
            (City.getCitiesOfCountry('MX') ?? [])
                .map((c) => c.name?.trim())
                .filter((name): name is string => Boolean(name)),
        ),
    ).sort();
    return _mexicoCitiesCache;
};

export const CURP_REGEX = /^[A-Z][AEIOUX][A-Z]{2}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[HM][A-Z]{5}[A-Z0-9]\d$/;

export const CURP_LOOKUP_URL = 'https://www.gob.mx/curp/';
export const CURP_LOOKUP_FALLBACK_URL = 'https://www.google.com/search?q=consulta+CURP+gob.mx';

export const onlyDigits = (value: string) => value.replace(/\D/g, '');

export const normalizePhone = (value: string) => {
    const digits = onlyDigits(value);
    if (!digits) return '';
    if (digits.startsWith('52')) return `+${digits}`;
    return `+52${digits}`;
};

export const normalizeCurp = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 18);

export const getDocumentDisplayName = (uri: string) => {
    if (!uri) return '';
    const cleanUri = uri.split('?')[0].split('#')[0];
    const segments = cleanUri.split('/');
    return segments[segments.length - 1] || uri;
};
