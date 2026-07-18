const SENSITIVE_KEYS = new Set([
  'apikey',
  'authorization',
  'credential',
  'fcmtoken',
  'providerfcmtoken',
  'cachedtoken',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'jwt',
  'secret',
]);
const PREVIEWABLE_TOKEN_KEYS = new Set([
  'fcmtoken',
  'providerfcmtoken',
  'cachedtoken',
]);
const API_KEY_PATTERN = /\bda2-[a-z0-9]+\b/gi;
const BEARER_PATTERN = /(bearer\s+)[^\s,}]+/gi;
const FCM_TOKEN_PATTERN = /\b[a-z0-9_-]{12,}:[a-z0-9_-]{40,}\b/gi;

export const maskSecret = (value: string): string => {
  if (!value) return '[redacted]';
  if (value.length <= 12) return '[redacted]';
  return `${value.slice(0, 8)}...${value.slice(-4)}`;
};

const redactString = (value: string): string =>
  value
    .replace(API_KEY_PATTERN, '[redacted-api-key]')
    .replace(BEARER_PATTERN, '$1[redacted]')
    .replace(FCM_TOKEN_PATTERN, token => maskSecret(token));

export const sanitizeDiagnostics = (value: unknown, key = ''): unknown => {
  if (value == null) return value;

  const normalizedKey = key.replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (SENSITIVE_KEYS.has(normalizedKey)) {
    if (typeof value === 'string' && PREVIEWABLE_TOKEN_KEYS.has(normalizedKey))
      return maskSecret(value);
    return '[redacted]';
  }

  if (typeof value === 'string') return redactString(value);
  if (typeof value !== 'object') return value;

  if (Array.isArray(value)) {
    return value.map(item => sanitizeDiagnostics(item));
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(
      ([childKey, childValue]) => [
        childKey,
        sanitizeDiagnostics(childValue, childKey),
      ],
    ),
  );
};

export const logOrderDiagnostic = (
  event: string,
  meta?: Record<string, unknown>,
): void => {
  if (typeof __DEV__ !== 'undefined' && !__DEV__) return;
  console.info(
    '[orders]',
    sanitizeDiagnostics(meta ? { event, ...meta } : { event }),
  );
};
