/**
 * usePaymentSheet — Hook de alto nivel para el flujo de pago con Stripe.
 *
 * Responsabilidades:
 *  1. Solicita un PaymentIntent al backend (createPaymentIntent).
 *  2. Inicializa la PaymentSheet nativa de Stripe con el clientSecret.
 *  3. Presenta la PaymentSheet al usuario.
 *  4. Devuelve estado, error y función disparadora.
 *
 * Escalabilidad:
 *  - Acepta ephemeralKey y customerId para habilitar métodos guardados (Customer).
 *  - Separado del componente UI para que cualquier pantalla pueda dispararlo.
 *  - Error tipado para diferenciar cancelación del usuario de fallo real.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { useStripe } from '@stripe/stripe-react-native';
import { createPaymentIntent } from '../services/paymentIntentService';
import { getAuthenticatedUser } from '../services/authService';
import { getStoredStripeCustomerId } from '../services/stripeCustomerStore';
import { ALLOWS_DELAYED_PAYMENT_METHODS } from '../config/stripe';
import config from '../config/env';

const extractPkPrefix = (pk: string | undefined): string | null => {
  if (!pk) return null;
  const match = pk.match(/^pk_(?:test|live)_(51[A-Za-z0-9]+)/);
  // 17 = '5' + 16 del account
  return match ? match[1].slice(0, 17) : null;
};

export type PaymentSheetStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'presenting'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface PaymentSheetOptions {
  orderId: string;
  amountCents: number;
  currency?: string;
  tripId?: string;
  merchantDisplayName?: string;
}

export interface PaymentSheetResult {
  status: PaymentSheetStatus;
  paymentIntentId: string | null;
  error: string | null;
  isLoading: boolean;
  initAndPresent: (opts: PaymentSheetOptions) => Promise<boolean>;
  reset: () => void;
}

export const usePaymentSheet = (): PaymentSheetResult => {
  const { initPaymentSheet, presentPaymentSheet } = useStripe();

  const [status, setStatus] = useState<PaymentSheetStatus>('idle');
  const [paymentIntentId, setPaymentIntentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Evitar doble llamada si el usuario toca dos veces rápido + abortable
  const isInFlightRef = useRef(false);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  const reset = useCallback(() => {
    seqRef.current += 1;
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = null;
    isInFlightRef.current = false;
    setStatus('idle');
    setPaymentIntentId(null);
    setError(null);
  }, []);

  useEffect(() => () => {
    abortCtrlRef.current?.abort();
  }, []);

  const initAndPresent = useCallback(
    async (opts: PaymentSheetOptions): Promise<boolean> => {
      if (isInFlightRef.current) {
        abortCtrlRef.current?.abort();
        seqRef.current += 1;
      }
      isInFlightRef.current = true;
      const mySeq = ++seqRef.current;
      const ac = new AbortController();
      abortCtrlRef.current = ac;
      const isStale = (): boolean => ac.signal.aborted || mySeq !== seqRef.current;

      setStatus('loading');
      setError(null);

      try {
        if (isStale()) return false;
        const currentUser = await getAuthenticatedUser().catch(() => null);
        if (isStale()) return false;
        const storedCustomerId = currentUser?.userId
          ? await getStoredStripeCustomerId(currentUser.userId)
          : null;
        if (isStale()) return false;

        // 1. Pedir PaymentIntent al backend
        const intentResult = await createPaymentIntent(
          {
            orderId: opts.orderId,
            amountCents: opts.amountCents,
            currency: opts.currency ?? 'MXN',
            tripId: opts.tripId,
            customerId: storedCustomerId ?? undefined,
            customerEmail: currentUser?.email ?? undefined,
            customerName: currentUser?.username ?? undefined,
          },
          { signal: ac.signal },
        );
        if (isStale()) return false;

        setPaymentIntentId(intentResult.paymentIntentId);

        // Cross-check Stripe account (evita client_secret mismatch críptico)
        const clientPrefix = extractPkPrefix((config as unknown as { STRIPE_PUBLISHABLE_KEY?: string })?.STRIPE_PUBLISHABLE_KEY);
        const serverHint = (intentResult as unknown as { stripeAccountHint?: string | null })?.stripeAccountHint
          ? String((intentResult as unknown as { stripeAccountHint: string }).stripeAccountHint).slice(0, 17)
          : null;
        if (clientPrefix && serverHint && clientPrefix !== serverHint) {
          const msg =
            'Error de configuración de pagos: la clave pública del app no coincide con la cuenta del backend. ' +
            `Verifica STRIPE_PUBLISHABLE_KEY vs STRIPE_SECRET_KEY.`;
          console.error('[GDX] Stripe account mismatch (PaymentSheet)', { clientPrefix, serverHint });
          setStatus('error');
          setError(msg);
          isInFlightRef.current = false;
          return false;
        }

        // 2. Inicializar PaymentSheet con clientSecret
        const { error: initError } = await initPaymentSheet({
          merchantDisplayName: opts.merchantDisplayName ?? 'goDeluxe',
          paymentIntentClientSecret: intentResult.clientSecret,
          customerId: intentResult.customerId ?? storedCustomerId ?? undefined,
          customerEphemeralKeySecret:
            intentResult.customerEphemeralKeySecret ?? undefined,
          defaultBillingDetails: {
            address: { country: 'MX' },
          },
          appearance: {
            colors: {
              primary: '#111111',
              background: '#FFFFFF',
              componentBackground: '#F7F7F7',
              componentBorder: '#E5E5EA',
              componentDivider: '#E5E5EA',
              primaryText: '#111111',
              secondaryText: '#6E6E73',
              placeholderText: '#8E8E93',
              icon: '#111111',
              error: '#FF3B30',
            },
            shapes: {
              borderRadius: 14,
              borderWidth: 1,
            },
            primaryButton: {
              colors: {
                background: '#111111',
                text: '#FFFFFF',
                border: '#111111',
              },
              shapes: {
                borderRadius: 14,
              },
            },
          },
          style: 'alwaysLight',
          allowsDelayedPaymentMethods: ALLOWS_DELAYED_PAYMENT_METHODS,
        });

        if (isStale()) return false;
        if (initError) {
          const rawInitMsg = initError.message ?? '';
          const isInitMismatch =
            rawInitMsg.includes('client_secret') && rawInitMsg.includes('does not match');
          const friendlyInitMsg = isInitMismatch
            ? 'Error de configuración de pagos: la clave pública no coincide con la cuenta que creó el PaymentIntent. Verifica STRIPE_PUBLISHABLE_KEY vs STRIPE_SECRET_KEY.'
            : rawInitMsg || 'No se pudo inicializar el pago';
          if (!isStale()) {
            setStatus('error');
            setError(friendlyInitMsg);
          }
          isInFlightRef.current = false;
          return false;
        }

        if (isStale()) return false;
        setStatus('ready');

        // 3. Presentar PaymentSheet al usuario
        setStatus('presenting');
        if (isStale()) return false;
        const { error: presentError } = await presentPaymentSheet();

        if (isStale()) return false;
        if (presentError) {
          if (presentError.code === 'Canceled') {
            setStatus('cancelled');
            isInFlightRef.current = false;
            return false;
          }

          const rawMsg = presentError.message ?? '';
          const isMismatch =
            rawMsg.includes('client_secret') && rawMsg.includes('does not match');
          const friendlyMsg = isMismatch
            ? 'Error de configuración de pagos: la clave pública no coincide con la cuenta del backend.'
            : rawMsg || 'El pago no se pudo completar';
          setStatus('error');
          setError(friendlyMsg);
          isInFlightRef.current = false;
          return false;
        }

        if (isStale()) return false;
        setStatus('completed');
        isInFlightRef.current = false;
        abortCtrlRef.current = null;
        return true;
      } catch (err: unknown) {
        if (isStale() || (err instanceof Error && err.name === 'AbortError')) {
          if (!isStale()) setStatus('cancelled');
          isInFlightRef.current = false;
          return false;
        }
        const message = err instanceof Error ? err.message : 'Error al procesar el pago';
        if (!isStale()) {
          setStatus('error');
          setError(message);
        }
        isInFlightRef.current = false;
        return false;
      } finally {
        if (mySeq === seqRef.current) abortCtrlRef.current = null;
      }
    },
    [initPaymentSheet, presentPaymentSheet],
  );

  return {
    status,
    paymentIntentId,
    error,
    isLoading: status === 'loading' || status === 'presenting',
    initAndPresent,
    reset,
  };
};
