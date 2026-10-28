import React, { useEffect, useRef, useState } from 'react';
import {
  initPaymentSheet,
  initStripe,
  handleURLCallback,
  LinkDisplay,
  presentPaymentSheet,
  retrieveSetupIntent,
} from '@stripe/stripe-react-native';
import { ActivityIndicator, BackHandler, Linking } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { DriverBackupSetupIntent } from '../../types';
import { AppDialog } from '../ui/AppDialog';
import { DRIVER_UI as P } from '../ui/driverUiTheme';

export interface BackupCardSetupProps {
  visible: boolean;
  publishableKey: string;
  primaryButtonLabel: string;
  createSetupIntent: () => Promise<DriverBackupSetupIntent>;
  confirmSetupIntent: (setupIntentId: string) => Promise<unknown>;
  onComplete: () => void;
  onCancel: () => void;
  onError: (error: Error) => void;
}

let stripeInitKey: string | null = null;
let stripeInitPromise: Promise<void> | null = null;

const ensureStripeInitialized = (publishableKey: string): Promise<void> => {
  if (stripeInitKey !== publishableKey || !stripeInitPromise) {
    stripeInitKey = publishableKey;
    stripeInitPromise = initStripe({
      publishableKey,
      urlScheme: 'godeluxe',
      setReturnUrlSchemeOnAndroid: true,
    }).catch(error => {
      stripeInitKey = null;
      stripeInitPromise = null;
      throw error;
    });
  }
  return stripeInitPromise;
};

const isSetupIntentId = (value: unknown): value is string =>
  typeof value === 'string' && /^seti_(?:test_|live_)?[A-Za-z0-9_]+$/.test(value) && !value.includes('_secret_');

const RETURN_URL = 'godeluxe://wallet/backup/stripe-return';

const safeStripeError = (error: unknown, fallback: string): Error => {
  if (error && typeof error === 'object') {
    const stripeError = error as { code?: unknown; message?: unknown; stripeErrorCode?: unknown };
    const code = typeof stripeError.stripeErrorCode === 'string' && /^[a-z][a-z_]{0,63}$/.test(stripeError.stripeErrorCode)
      ? stripeError.stripeErrorCode
      : typeof stripeError.code === 'string' && /^[A-Za-z][A-Za-z_]{0,63}$/.test(stripeError.code)
        ? stripeError.code
        : null;
    // Pass only a bounded error code to the shared Spanish error mapper.
    if (code) return Object.assign(new Error(fallback), {
      code: 'STRIPE_BACKUP_SETUP_FAILED', details: { stripeCode: code },
    });
  }
  return new Error(fallback);
};

/**
 * Runs Stripe's native PaymentSheet setup flow.  This component deliberately
 * owns every Stripe SDK import so WalletScreen only sees safe callbacks and
 * never handles PAN, CVC, or a PaymentMethod object.
 */
export default function BackupCardSetup({
  visible,
  publishableKey,
  primaryButtonLabel,
  createSetupIntent,
  confirmSetupIntent,
  onComplete,
  onCancel,
  onError,
}: BackupCardSetupProps) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<'preparing' | 'presenting' | 'confirming'>('preparing');
  const operationRef = useRef(0);
  const callbacksRef = useRef({ createSetupIntent, confirmSetupIntent, onComplete, onCancel, onError, primaryButtonLabel, t });
  callbacksRef.current = { createSetupIntent, confirmSetupIntent, onComplete, onCancel, onError, primaryButtonLabel, t };

  useEffect(() => {
    if (!visible) {
      operationRef.current += 1;
      return undefined;
    }

    const operation = ++operationRef.current;
    let active = true;
    let canCancel = true;
    let urlSubscription: ReturnType<typeof Linking.addEventListener> | undefined;
    const isCurrent = () => active && operationRef.current === operation;
    const callbacks = callbacksRef.current;
    let openingSheet = false;
    const backSubscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canCancel && isCurrent()) {
        operationRef.current += 1;
        callbacksRef.current.onCancel();
      }
      return true;
    });

    setPhase('preparing');
    const run = async () => {
      try {
        if (!publishableKey || !/^pk_(?:test|live)_[A-Za-z0-9]+$/.test(publishableKey)) {
          throw new Error('STRIPE_NOT_CONFIGURED');
        }

        await ensureStripeInitialized(publishableKey);
        if (!isCurrent()) return;

        // Forward only this flow's bank-authentication return to the SDK.
        // The URL (which can contain a client secret) never enters Wallet state.
        urlSubscription = Linking.addEventListener('url', ({ url }) => {
          if (isCurrent() && url.split(/[?#]/)[0] === RETURN_URL) {
            handleURLCallback(url).catch(() => undefined);
          }
        });

        const setup = await callbacks.createSetupIntent();
        if (!isCurrent()) return;
        if (!isSetupIntentId(setup.setupIntentId)
          || typeof setup.clientSecret !== 'string'
          || !/^seti_[A-Za-z0-9_]+_secret_[A-Za-z0-9_]+$/.test(setup.clientSecret)
          || !setup.clientSecret.startsWith(`${setup.setupIntentId}_secret_`)) {
          throw new Error('INVALID_SETUP_INTENT');
        }

        openingSheet = true;
        const initialized = await initPaymentSheet({
          setupIntentClientSecret: setup.clientSecret,
          merchantDisplayName: 'GoDeluxe',
          returnURL: RETURN_URL,
          paymentMethodOrder: ['card'],
          allowsDelayedPaymentMethods: false,
          link: { display: LinkDisplay.NEVER },
          primaryButtonLabel: callbacks.primaryButtonLabel,
          appearance: {
            colors: {
              primary: P.primary,
              background: P.surface,
              componentBackground: P.surface,
              componentBorder: P.outlineVariant,
              componentDivider: P.outlineVariant,
              primaryText: P.text,
              secondaryText: P.textSecondary,
              componentText: P.text,
              placeholderText: P.textSecondary,
              icon: P.text,
              error: P.error,
            },
            shapes: { borderRadius: 16, borderWidth: 1 },
          },
        });
        if (!isCurrent()) return;
        if (initialized.error) {
          throw initialized.error;
        }

        canCancel = false;
        setPhase('presenting');
        const presented = await presentPaymentSheet();
        if (!isCurrent()) return;
        if (presented.didCancel || presented.error?.code === 'Canceled') {
          callbacksRef.current.onCancel();
          return;
        }
        if (presented.error) {
          throw presented.error;
        }

        // PaymentSheet returns the result of the sheet, not the SetupIntent
        // identifier. Retrieve it through the native SDK while the secret is
        // still in memory, then send only the non-sensitive seti_ ID to our
        // backend for ownership and status verification.
        setPhase('confirming');
        openingSheet = false;
        const retrieved = await retrieveSetupIntent(setup.clientSecret);
        if (!isCurrent()) return;
        if (retrieved.error || !retrieved.setupIntent) {
          throw retrieved.error ?? new Error('SETUP_INTENT_MISSING');
        }
        const setupIntent = retrieved.setupIntent;
        if (!isSetupIntentId(setupIntent.id)
          || setupIntent.id !== setup.setupIntentId
          || !['Succeeded', 'succeeded'].includes(String(setupIntent.status))) {
          throw new Error('SETUP_INTENT_NOT_CONFIRMED');
        }

        await callbacks.confirmSetupIntent(setupIntent.id);
        if (isCurrent()) callbacksRef.current.onComplete();
      } catch (error) {
        if (isCurrent()) {
          const fallback = openingSheet
            ? callbacks.t('wallet.backupOpenError', 'Stripe could not open the card form.')
            : callbacks.t('wallet.backupConfirmError', 'The backup card could not be confirmed.');
          const nativeMessage = error && typeof error === 'object' && 'message' in error
            ? (error as { message?: unknown }).message
            : null;
          const accountMismatch = openingSheet && typeof nativeMessage === 'string'
            && nativeMessage.includes('client_secret provided does not match any associated SetupIntent on this account');
          callbacksRef.current.onError(accountMismatch
            ? Object.assign(new Error(callbacks.t('wallet.backupStripeAccountMismatch', 'This app and the server use keys from different Stripe accounts. Contact support to correct the configuration.')), { code: 'STRIPE_BACKUP_ACCOUNT_MISMATCH' })
            : safeStripeError(error, fallback));
        }
      }
    };

    void run();
    return () => {
      active = false;
      operationRef.current += 1;
      urlSubscription?.remove();
      backSubscription.remove();
    };
  }, [publishableKey, visible]);

  if (!visible || phase === 'presenting') return null;

  return <AppDialog visible presentation="overlay" icon="lock-outline"
    overlayTestID="wallet-backup-setup-loading"
    title={phase === 'confirming' ? t('wallet.backupConfirmingTitle', 'Confirming your backup card') : t('wallet.backupPreparingTitle', 'Preparing secure card setup')}
    message={phase === 'confirming'
      ? t('wallet.backupConfirmingMessage', 'Wait while we verify that your card was registered.')
      : t('wallet.backupPreparingMessage', 'Stripe will open the card form inside GoDeluxe. Your full card number and security code stay with Stripe.')}
    actions={phase === 'preparing' ? [{ label: t('common.cancel', 'Cancel'), variant: 'secondary',
      testID: 'wallet-backup-setup-cancel', onPress: () => { operationRef.current += 1; onCancel(); } }] : []}>
    <ActivityIndicator color={P.primary} size="small" />
  </AppDialog>;
}
