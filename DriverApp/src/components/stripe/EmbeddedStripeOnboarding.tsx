import React from 'react';

export interface EmbeddedStripeOnboardingProps {
  visible?: boolean;
  publishableKey?: string;
  locale?: string;
  title?: string;
  fetchClientSecret?: () => Promise<string>;
  onExit?: () => void;
  onLoadError?: (event: { error: { type: string; message?: string } }) => void;
}

/**
 * En el modo Stripe Connect Custom 100% nativo, la app nunca inicializa
 * el componente de onboarding de Stripe ni muestra modales externos.
 * Toda la recolección bancaria se realiza de forma nativa en Mi Billetera.
 */
export default function EmbeddedStripeOnboarding(_props: EmbeddedStripeOnboardingProps) {
  return null;
}

