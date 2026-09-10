import React, { useMemo } from 'react';
import {
  ConnectAccountOnboarding,
  ConnectComponentsProvider,
  loadConnectAndInitialize,
} from '@stripe/stripe-react-native';
import { View } from 'react-native';

export interface EmbeddedStripeOnboardingProps {
  visible: boolean;
  publishableKey: string;
  locale: string;
  title: string;
  fetchClientSecret: () => Promise<string>;
  onExit: () => void;
  onLoadError: (event: { error: { type: string; message?: string } }) => void;
}

/**
 * Stripe's native Connect component owns the authenticated WebView and the
 * sensitive AccountSession. The wallet screen only supplies callbacks and
 * never imports Stripe infrastructure directly.
 */
export default function EmbeddedStripeOnboarding({
  visible,
  publishableKey,
  locale,
  title,
  fetchClientSecret,
  onExit,
  onLoadError,
}: EmbeddedStripeOnboardingProps) {
  const connectInstance = useMemo(() => loadConnectAndInitialize({
    publishableKey,
    fetchClientSecret,
    locale,
    appearance: {
      overlays: 'dialog',
      variables: {
        colorPrimary: '#171717',
        colorBackground: '#FFFFFF',
        colorText: '#1C1B1F',
        colorSecondaryText: '#625F66',
        colorDanger: '#B3261E',
        borderRadius: '16px',
        spacingUnit: '10px',
        buttonPrimaryColorBackground: '#171717',
        buttonPrimaryColorBorder: '#171717',
        buttonPrimaryColorText: '#FFFFFF',
      },
    },
  }), [fetchClientSecret, locale, publishableKey]);

  if (!visible) return null;

  return (
    <View testID="wallet-stripe-connect-embedded">
      <ConnectComponentsProvider connectInstance={connectInstance}>
        <ConnectAccountOnboarding
          title={title}
          collectionOptions={{ fields: 'eventually_due', futureRequirements: 'include' }}
          onExit={onExit}
          onLoadError={onLoadError}
        />
      </ConnectComponentsProvider>
    </View>
  );
}
