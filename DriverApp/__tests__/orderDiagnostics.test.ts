import {
  maskSecret,
  sanitizeDiagnostics,
} from '../src/utils/secureDiagnostics';

describe('secure order diagnostics', () => {
  it('redacts nested API, bearer and FCM credentials without hiding useful booleans', () => {
    const apiKey = 'da2-abcdefghijklmnopqrstuvwxyz';
    const fcmToken =
      'abcdefghijklmnopqrst:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const sanitized = sanitizeDiagnostics({
      apiKey,
      diagnostics: {
        fcmToken,
        providerFcmToken: fcmToken,
        tokenMatchesProvider: true,
        error: `Authorization: Bearer ${apiKey}`,
      },
    });
    const output = JSON.stringify(sanitized);

    expect(output).not.toContain(apiKey);
    expect(output).not.toContain(fcmToken);
    expect(output).toContain('tokenMatchesProvider');
    expect(output).toContain('true');
    expect(output).toContain('[redacted]');
  });

  it('keeps only a short preview for long secrets', () => {
    expect(maskSecret('abcdefghijklmnop')).toBe('abcdefgh...mnop');
  });
});
