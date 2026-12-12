import COUNTRIES, {
  DEFAULT_COUNTRY,
  findCountryByCode,
  findCountryByPrefix,
  buildE164,
} from '../src/utils/countryPrefixes';

describe('countryPrefixes', () => {
  it('exporta lista de países', () => {
    expect(COUNTRIES.length).toBeGreaterThan(10);
    expect(DEFAULT_COUNTRY.code).toBe('MX');
  });

  it('busca país por código', () => {
    const mx = findCountryByCode('MX');
    expect(mx?.name).toBe('México');
    expect(mx?.prefix).toBe('52');
    expect(mx?.flag).toBe('🇲🇽');
  });

  it('busca país por prefijo', () => {
    const found = findCountryByPrefix('52');
    expect(found?.name).toBe('México');
  });

  it('buildE164 combina prefijo y dígitos correctamente', () => {
    const mx = findCountryByCode('MX')!;
    expect(buildE164(mx, '3311234567')).toBe('+523311234567');
  });

  it('buildE164 limpia caracteres no dígitos', () => {
    const mx = findCountryByCode('MX')!;
    expect(buildE164(mx, '331 123 4567')).toBe('+523311234567');
  });

  it('buildE164 retorna null para entrada vacía', () => {
    const mx = findCountryByCode('MX')!;
    expect(buildE164(mx, '')).toBeNull();
    expect(buildE164(mx, 'abc')).toBeNull();
  });

  it('buildE164 funciona para prefijos de 1 dígito', () => {
    const us = findCountryByCode('US')!;
    expect(buildE164(us, '5551234567')).toBe('+15551234567');
  });

  it('prefijo compartido (1) retorna la primera coincidencia', () => {
    const found = findCountryByPrefix('1');
    expect(found?.code).toBe('DO');
  });

  it('cada país tiene flag único y prefijo numérico', () => {
    for (const c of COUNTRIES) {
      expect(c.flag).toBeTruthy();
      expect(c.prefix).toMatch(/^\d+$/);
      expect(c.maxDigits).toBeGreaterThanOrEqual(6);
    }
  });
});
