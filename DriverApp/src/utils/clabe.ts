/** Validates a Mexican CLABE using its 18-digit checksum. */
export const normalizeClabe = (value: string) => value.replace(/\s+/g, '').trim();

export const MEXICAN_BANKS: Record<string, string> = {
  '000': 'Banco de Pruebas (Stripe Sandbox)',
  '002': 'Citibanamex',
  '012': 'BBVA México',
  '014': 'Santander',
  '021': 'HSBC México',
  '030': 'Banco del Bajío',
  '036': 'Inbursa',
  '042': 'Mifel',
  '044': 'Scotiabank',
  '058': 'Banregio',
  '059': 'Invex',
  '060': 'Bansi',
  '062': 'Afirme',
  '072': 'Banorte',
  '106': 'Bank of America',
  '127': 'Banco Azteca',
  '136': 'Intercam',
  '137': 'Bancoppel',
  '140': 'Compartamos Banco',
  '145': 'Banco Sabadell',
  '166': 'Banco del Bienestar',
  '638': 'Nu México',
  '646': 'STP (Sistema de Transferencias)',
  '659': 'Hey Banco',
  '670': 'Klar',
  '684': 'Spin by OXXO',
  '722': 'Mercado Pago Wallet',
  '846': 'STP',
};

export const getBankNameFromClabe = (value: string): string | null => {
  const digits = normalizeClabe(value);
  if (digits.length < 3) return null;
  const bankCode = digits.slice(0, 3);
  return MEXICAN_BANKS[bankCode] ?? (digits.length >= 3 ? 'Banco participante' : null);
};

export const formatClabeWithSpaces = (value: string): string => {
  const digits = normalizeClabe(value).slice(0, 18);
  const parts: string[] = [];
  if (digits.length > 0) parts.push(digits.slice(0, 4));
  if (digits.length > 4) parts.push(digits.slice(4, 8));
  if (digits.length > 8) parts.push(digits.slice(8, 12));
  if (digits.length > 12) parts.push(digits.slice(12, 16));
  if (digits.length > 16) parts.push(digits.slice(16, 18));
  return parts.join(' ');
};

export const isValidClabe = (value: string) => {
  const clabe = normalizeClabe(value);
  if (!/^\d{18}$/.test(clabe)) return false;
  const weights = [3, 7, 1];
  const sum = clabe
    .slice(0, 17)
    .split('')
    .reduce((total, digit, index) => total + (Number(digit) * weights[index % 3]) % 10, 0);
  return (10 - (sum % 10)) % 10 === Number(clabe[17]);
};

export const maskClabe = (value: string) => {
  const clabe = normalizeClabe(value);
  return clabe.length >= 4 ? `•••• •••• •••• ${clabe.slice(-4)}` : '';
};
