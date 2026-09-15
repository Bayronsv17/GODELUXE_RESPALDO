import { isValidClabe, maskClabe, normalizeClabe } from '../src/utils/clabe';

describe('CLABE utilities', () => {
  it('normalizes and validates a CLABE checksum', () => {
    const value = '646180157012345676';
    expect(normalizeClabe(' 6461 8015 7012 3456 76 ')).toBe(value);
    expect(isValidClabe(value)).toBe(true);
    expect(isValidClabe('646180157012345677')).toBe(false);
  });

  it('masks the bank account before display', () => {
    expect(maskClabe('646180157012345676')).toBe('•••• •••• •••• 5676');
    expect(maskClabe('123')).toBe('');
  });
});
