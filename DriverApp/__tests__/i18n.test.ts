import { NativeModules } from 'react-native';
import i18n, { getAppLocale, resolveDeviceLanguage } from '../src/i18n';

const criticalKeys = [
  'drawer.home',
  'drawer.wallet',
  'drawer.performance',
  'drawer.profile',
  'drawer.guide',
  'drawer.experience',
  'wallet.title',
  'wallet.trips',
  'wallet.payouts',
  'wallet.today',
  'wallet.all',
  'wallet.netEarnings',
  'performance.title',
  'performance.daily',
  'performance.netEarnings',
  'performance.averageNet',
  'performance.netPerKm',
  'performance.rating',
  'performance.partialCoverage',
  'performance.addressUnavailable',
  'profile.title',
  'profile.verified',
  'profile.underReview',
  'profile.needsAttention',
  'profile.personalInfo',
  'profile.documentProgress',
  'profile.contactSupport',
  'chat.supportTitle',
  'chat.noMessages',
  'chat.typeMessage',
  'inbox.title',
  'summary.completed',
  'summary.yourEarnings',
  'summary.baseFare',
  'summary.platformFee',
  'summary.platformFeeDue',
  'summary.netEarnings',
  'summary.netAfterFee',
  'summary.cashCollected',
  'summary.paidByCard',
  'summary.paidInCash',
  'summary.pendingReconciliation',
  'summary.passengerRating',
  'onboarding.approval.titleFallback',
  'onboarding.trips.title',
  'onboarding.earnings.title',
  'onboarding.safety.title',
];

describe('driver i18n', () => {
  afterEach(() => {
    NativeModules.RNLocalize = undefined;
  });

  it('resolves English and Spanish from the device locale and falls back to English', () => {
    NativeModules.RNLocalize = { getLocales: () => [{ languageTag: 'en-US', languageCode: 'en' }] };
    expect(resolveDeviceLanguage()).toBe('en');

    NativeModules.RNLocalize = { getLocales: () => [{ languageTag: 'es-MX', languageCode: 'es' }] };
    expect(resolveDeviceLanguage()).toBe('es');

    NativeModules.RNLocalize = { getLocales: () => [{ languageTag: 'fr-FR', languageCode: 'fr' }] };
    expect(resolveDeviceLanguage()).toBe('en');
  });

  it('has critical DriverApp resources in English and Spanish without raw keys', () => {
    for (const language of ['en', 'es']) {
      i18n.changeLanguage(language);

      for (const key of criticalKeys) {
        const translated = i18n.t(key);
        expect(translated).toBeTruthy();
        expect(translated).not.toBe(key);
      }
    }
  });

  it('uses Mexican formatting for both Spanish locales and keeps accents in the auth flow', async () => {
    for (const language of ['es-MX', 'es-US']) {
      NativeModules.RNLocalize = { getLocales: () => [{ languageTag: language }] };
      expect(resolveDeviceLanguage()).toBe('es');
      await i18n.changeLanguage(language);
      expect(getAppLocale()).toBe('es-MX');
      expect(i18n.t('auth.email')).toBe('Correo electrónico');
      expect(i18n.t('auth.password')).toBe('Contraseña');
      expect(i18n.t('auth.login')).toBe('Iniciar sesión');
      expect(i18n.t('registration.yearPlaceholder')).toBe('Selecciona el año');
    }
  });

  it('keeps English and Spanish resource trees aligned for screen namespaces', () => {
    const namespaces = ['auth', 'registration', 'rating', 'drawer', 'wallet', 'performance', 'profile', 'chat', 'inbox', 'summary', 'onboarding'];
    const enBundle = i18n.getResourceBundle('en', 'translation');
    const esBundle = i18n.getResourceBundle('es', 'translation');

    for (const namespace of namespaces) {
      expect(Object.keys(esBundle[namespace]).sort()).toEqual(Object.keys(enBundle[namespace]).sort());
    }
  });
});
