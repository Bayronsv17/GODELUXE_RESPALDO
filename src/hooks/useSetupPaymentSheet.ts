import { useCallback, useEffect, useRef, useState } from 'react';
import { useStripe } from '@stripe/stripe-react-native';
import {
  createSetupPaymentMethod,
  getCachedSetupIntent,
  setCachedSetupIntent,
  invalidateSetupIntentCache,
} from '../services/paymentIntentService';
import { setStoredStripeCustomerId } from '../services/stripeCustomerStore';
import { ALLOWS_DELAYED_PAYMENT_METHODS } from '../config/stripe';
import config from '../config/env';

const extractPkPrefix = (pk: string | undefined): string | null => {
  if (!pk) return null;
  const match = pk.match(/^pk_(?:test|live)_(51[A-Za-z0-9]+)/);
  // 17 = '5' + 16 del account (ej: 51U8aL30VObZo6PE0)
  return match ? match[1].slice(0, 17) : null;
};

export type SetupPaymentSheetStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'presenting'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface SetupPaymentSheetOptions {
  userId: string;
  customerId?: string | null;
  customerEmail?: string;
  customerName?: string;
  orderId?: string;
  tripId?: string;
  merchantDisplayName?: string;
}

export interface SetupPaymentSheetResult {
  status: SetupPaymentSheetStatus;
  customerId: string | null;
  setupIntentId: string | null;
  error: string | null;
  isLoading: boolean;
  initAndPresent: (opts: SetupPaymentSheetOptions) => Promise<boolean>;
  reset: () => void;
}

export const useSetupPaymentSheet = (): SetupPaymentSheetResult => {
  const { initPaymentSheet, presentPaymentSheet } = useStripe();

  const [status, setStatus] = useState<SetupPaymentSheetStatus>('idle');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [setupIntentId, setSetupIntentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isInFlightRef = useRef(false);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  const reset = useCallback(() => {
    seqRef.current += 1;
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = null;
    isInFlightRef.current = false;
    setStatus('idle');
    setCustomerId(null);
    setSetupIntentId(null);
    setError(null);
  }, []);

  useEffect(() => () => {
    abortCtrlRef.current?.abort();
  }, []);

  const initAndPresent = useCallback(async (opts: SetupPaymentSheetOptions): Promise<boolean> => {
    // Si hay vuelo previo, abortarlo para no bloquear nuevo tap (fix ventana pegada)
    if (isInFlightRef.current) {
      abortCtrlRef.current?.abort();
      seqRef.current += 1;
    }
    isInFlightRef.current = true;
    const mySeq = ++seqRef.current;
    const ac = new AbortController();
    abortCtrlRef.current = ac;

    const isStale = (): boolean => ac.signal.aborted || mySeq !== seqRef.current;

    let usedCache = false;
    let result: Awaited<ReturnType<typeof createSetupPaymentMethod>> | null = getCachedSetupIntent(opts.userId, opts.customerId);

    // Si hay cache, no mostramos "Preparando..." — Stripe aparece instantáneo
    if (!result) {
      setStatus('loading');
      setError(null);
    } else {
      // Cache hit: muestra "Preparando..." solo un frame para evitar flash, pero no bloquea
      setError(null);
      // Mantén loading brevemente para que initPaymentSheet tenga estado coherente, pero no bloquea UI
      setStatus('loading');
    }

    try {
      if (result) {
        console.log('[GDX] createSetupPaymentMethod - cache hit, skip network');
        usedCache = true;
        // Pequeño delay para que la animación del Modal no haga jank en cache hit
        await new Promise<void>((r) => setTimeout(r, 50));
      } else {
        console.log('[GDX] createSetupPaymentMethod - starting');
        result = await createSetupPaymentMethod(
          {
            userId: opts.userId,
            customerId: opts.customerId ?? undefined,
            customerEmail: opts.customerEmail,
            customerName: opts.customerName,
            orderId: opts.orderId,
            tripId: opts.tripId,
          },
          { signal: ac.signal },
        );
        if (isStale()) return false;
        console.log('[GDX] createSetupPaymentMethod - success, customerId:', result.customerId);
        setCachedSetupIntent(opts.userId, opts.customerId, result);
      }
      if (isStale()) return false;

      setCustomerId(result.customerId);
      setSetupIntentId(result.setupIntentId);

      await setStoredStripeCustomerId(opts.userId, result.customerId);

      // Cross-check Stripe account: evita "client_secret does not match" críptico
      const clientPrefix = extractPkPrefix((config as unknown as { STRIPE_PUBLISHABLE_KEY?: string })?.STRIPE_PUBLISHABLE_KEY);
      const serverHint = result.stripeAccountHint ? String(result.stripeAccountHint).slice(0, 17) : null;
      if (clientPrefix && serverHint && clientPrefix !== serverHint) {
        const msg =
          'Error de configuración de pagos: la clave pública del app no coincide con la cuenta del backend. ' +
          `Verifica STRIPE_PUBLISHABLE_KEY (hint ${clientPrefix}) vs backend (${serverHint}).`;
        console.error('[GDX] Stripe account mismatch', { clientPrefix, serverHint });
        setStatus('error');
        setError(msg);
        isInFlightRef.current = false;
        return false;
      }

      if (isStale()) {
        isInFlightRef.current = false;
        return false;
      }

      let initRetries = 2;
      let initError: { code?: string; message?: string } | undefined;

      do {
        if (isStale()) {
          isInFlightRef.current = false;
          return false;
        }
        console.log('[GDX] initPaymentSheet - attempt', 3 - initRetries);
        const { error } = await initPaymentSheet({
          merchantDisplayName: opts.merchantDisplayName ?? 'goDeluxe',
          setupIntentClientSecret: result.setupIntentClientSecret,
          customerId: result.customerId,
          customerEphemeralKeySecret: result.customerEphemeralKeySecret,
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

        if (!error) {
          initError = undefined;
          console.log('[GDX] initPaymentSheet - success');
          break;
        }
        initError = error;
        console.warn('[GDX] initPaymentSheet - failed:', error.code, error.message);
        initRetries--;
        if (initRetries > 0) {
          await new Promise<void>((r) => setTimeout(r, 500));
        }
      } while (initRetries > 0);

      if (isStale()) {
        isInFlightRef.current = false;
        return false;
      }

      if (initError) {
        const errMsg = initError.message ?? 'No se pudo inicializar el método de pago';
        if (!isStale()) {
          setStatus('error');
          setError(`Init payment sheet falló: ${errMsg}`);
        }
        isInFlightRef.current = false;
        return false;
      }

      if (isStale()) {
        isInFlightRef.current = false;
        return false;
      }

      setStatus('ready');
      setStatus('presenting');
      if (isStale()) {
        isInFlightRef.current = false;
        return false;
      }
      console.log('[GDX] presentPaymentSheet - starting');
      const { error: presentError } = await presentPaymentSheet();

      if (isStale()) {
        isInFlightRef.current = false;
        return false;
      }

      if (presentError) {
        console.warn('[GDX] presentPaymentSheet - error:', presentError.code, presentError.message);
        if (isStale()) {
          isInFlightRef.current = false;
          return false;
        }
        if (presentError.code === 'Canceled') {
          setStatus('cancelled');
          isInFlightRef.current = false;
          return false;
        }

        const rawMsg = presentError.message ?? '';
        const isMismatch =
          rawMsg.includes('client_secret') && rawMsg.includes('does not match');
        const friendlyMsg = isMismatch
          ? 'Error de configuración de pagos: la clave pública no coincide con la cuenta que creó el SetupIntent. Verifica STRIPE_PUBLISHABLE_KEY vs STRIPE_SECRET_KEY del backend.'
          : rawMsg || 'No se pudo guardar el método de pago';

        setStatus('error');
        setError(friendlyMsg);
        isInFlightRef.current = false;
        return false;
      }

      if (isStale()) {
        isInFlightRef.current = false;
        return false;
      }

      // Consumido: invalida cache para que el próximo tap cree uno fresco
      invalidateSetupIntentCache(opts.userId, opts.customerId);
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
      // Si falló con cache, invalídalo para reintentar con red
      if (usedCache) invalidateSetupIntentCache(opts.userId, opts.customerId);
      const message = err instanceof Error ? err.message : 'Error al guardar el método de pago';
      const code = (err as { code?: string | null })?.code ?? null;
      console.warn('[GDX] useSetupPaymentSheet catch:', JSON.stringify({ message, code }), err);
      if (!isStale()) {
        setStatus('error');
        setError(message);
      }
      isInFlightRef.current = false;
      return false;
    } finally {
      if (mySeq === seqRef.current) {
        abortCtrlRef.current = null;
      }
    }
  }, [initPaymentSheet, presentPaymentSheet]);

  return {
    status,
    customerId,
    setupIntentId,
    error,
    isLoading: status === 'loading' || status === 'presenting',
    initAndPresent,
    reset,
  };
};