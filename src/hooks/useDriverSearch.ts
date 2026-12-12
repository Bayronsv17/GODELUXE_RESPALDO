/**
 * useDriverSearch — Máquina de estados para el flujo de búsqueda de conductor.
 *
 * Estados: idle → searching → resolving_driver → driver_found | error
 *
 * Flujo real:
 *  1. Crea el viaje real en backend vía POST /trips.
 *  2. Crea el Order en AppSync con estado PENDING.
 *  3. Espera asignación real desde la app Driver vía suscripción al Order.
 *  4. Cuando el Order pasa a ACCEPTED, transiciona a 'resolving_driver' y ejecuta
 *     la hidratación obligatoria: getCar(carId) + getProviderByUserId(car.userId)
 *     con reintentos. NO se transiciona a 'driver_found' hasta tener al menos
 *     nombre, modelo y placas. Errores se loguean, no se silencian.
 *
 * Memory safety:
 *  - unsubscribe de suscripción en cleanup (unmount mid-search).
 *  - cancelSearch() cierra la suscripción si el usuario cancela manualmente.
 */
import { useState, useRef, useCallback, useEffect } from 'react';
import {
  createOrder,
  subscribeToOrder,
  getCarById,
  getOrderById,
  getOrderStatusById,
  getProviderByUserId,
  updateOrderStatus,
  updateOrderFinancialState,
  type Order,
} from '../services/amplifyDataService';
import { createTrip, type CreateTripResponse } from '../services/tripService';
import { cancelPaymentIntent, createPaymentIntent, expireSearchPayment, PaymentServiceError } from '../services/paymentIntentService';
import { clearStoredStripeCustomerId } from '../services/stripeCustomerStore';
import { linkOrderToTrip } from '../services/tripLinkStore';
import {
  initializeOrderFinancialState,
  markOrderFinancialCanceled,
} from '../services/financialLedgerService';
import type { DriverInfo } from '../types/driver';

const DRIVER_SEARCH_TIMEOUT_MS = 90_000;
const ORDER_SYNC_POLL_MS = 3_000;
const HYDRATION_MAX_ATTEMPTS = 4;
const HYDRATION_RETRY_DELAY_MS = 1_500;
// Piso tarifario del servidor (MXN). Solo se usa como respaldo local si la Trip API no responde.
const SERVER_MIN_FARE_MXN = 38;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const errorToMessage = (error: unknown): string => {
  if (error instanceof Error && error.message) return error.message;

  const candidate = error as {
    message?: string;
    errors?: Array<{ message?: string }>;
    data?: { errors?: Array<{ message?: string }> };
  };

  return (
    candidate?.errors?.[0]?.message ??
    candidate?.data?.errors?.[0]?.message ??
    candidate?.message ??
    'Error al buscar conductor'
  );
};

// ─── Tipos públicos ───────────────────────────────────────────────────────────

export type DriverSearchStatus = 'idle' | 'searching' | 'resolving_driver' | 'driver_found' | 'error';

export interface SearchParams {
  userId: string;
  originLatitude: number;
  originLongitude: number;
  destLatitude: number;
  destLongitude: number;
  originAddress: string;
  destAddress: string;
  originDisplayName?: string;
  destDisplayName?: string;
  distanceKm: number;
  price: number;
  serviceType: string;
  passengerUsername: string;
  preferences?: string[];
  scheduledFor?: string | null;
  paymentIntentId?: string | null;
  paymentProvider?: string | null;
  paymentMethodId?: string | null;
  customerId?: string | null;
  paymentMethodLabel?: string | null;
  currency?: string;
  amountAuthorizedCents?: number | null;
}

export interface UseDriverSearchResult {
  status: DriverSearchStatus;
  driver: DriverInfo | null;
  orderId: string | null;
  trip: CreateTripResponse | null;
  agreedFare: number | null;
  error: string | null;
  isReleasePending: boolean;
  startSearch: (params: SearchParams) => Promise<void>;
  cancelSearch: () => Promise<{ success: boolean; holdReleaseStatus: 'released' | 'pending' | 'not_applicable' }>;
  retrySearch: () => Promise<void>;
}

// ─── Utilidades ──────────────────────────────────────────────────────────────

/** Calcula ETA en minutos dado distancia en km asumiendo 30 km/h en ciudad */
const calculateEtaMinutes = (
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): number => {
  const R = 6371; // Radio Tierra en km
  const dLat = ((toLat - fromLat) * Math.PI) / 180;
  const dLng = ((toLng - fromLng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((fromLat * Math.PI) / 180) *
      Math.cos((toLat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  const distanceKm = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.max(1, Math.round((distanceKm / 30) * 60));
};

const isMachineIdentifier = (value: string): boolean => {
  const normalized = value.trim();
  if (!normalized) return true;
  if (UUID_REGEX.test(normalized)) return true;
  if (/^[0-9a-f]{24,}$/i.test(normalized)) return true;
  if (/^[a-z0-9_-]{20,}$/i.test(normalized) && !/[\s@]/.test(normalized)) return true;
  return false;
};

const humanizeFromEmail = (email: string | null | undefined): string | null => {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  const localPart = normalized.split('@')[0]?.trim();
  if (!localPart) return null;
  if (isMachineIdentifier(localPart)) return null;

  return localPart
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

const toDriverDisplayName = (candidates: Array<string | null | undefined>): string => {
  for (const candidate of candidates) {
    const normalized = candidate?.trim();
    if (!normalized) continue;
    if (normalized.includes('@')) {
      const emailName = humanizeFromEmail(normalized);
      if (emailName) return emailName;
      continue;
    }
    if (!isMachineIdentifier(normalized)) return normalized;
  }

  return 'Conductor asignado';
};

const normalizeVehicleTierLabel = (value: string | null | undefined): string => {
  const normalized = value?.trim();
  if (!normalized) return 'Tu categoría seleccionada';

  const key = normalized.toLowerCase();
  if (key === 'go taxi' || key === 'taxi' || key === 'uberx' || key === 'go lite' || key === 'lite') return 'Go Taxi';
  if (key === 'go select' || key === 'select' || key === 'comfort' || key === 'go comfort') return 'Go Select';
  if (key === 'go deluxe' || key === 'deluxe' || key === 'black' || key === 'go black') return 'Go Deluxe';
  if (key === 'go crew' || key === 'crew' || key === 'xl' || key === 'go xl') return 'Go Crew';
  if (key === 'moto' || key === 'go moto') return 'Go Moto';
  if (key === 'green' || key === 'go green') return 'Go Green';

  return normalized;
};

// ─── Hook ─────────────────────────────────────────────────────────────────────

export const useDriverSearch = (): UseDriverSearchResult => {
  const [status, setStatus] = useState<DriverSearchStatus>('idle');
  const [driver, setDriver] = useState<DriverInfo | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [trip, setTrip] = useState<CreateTripResponse | null>(null);
  const [agreedFare, setAgreedFare] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const orderSubscriptionRef = useRef<ReturnType<typeof subscribeToOrder> | null>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const orderPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hydrationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRequestRef = useRef(0);
  const activeOrderIdRef = useRef<string | null>(null);
  const activePaymentIntentIdRef = useRef<string | null>(null);
  const currentStatusRef = useRef<DriverSearchStatus>('idle');
  const searchExpiredRef = useRef(false);
  const expiryInFlightRef = useRef<number | null>(null);
  const expiryRetryCountRef = useRef(0);

  const cancelOrderOnBackend = useCallback(async (targetOrderId: string | null): Promise<{ success: boolean; holdReleaseStatus: 'released' | 'pending' | 'not_applicable' }> => {
    if (!targetOrderId) {
      return { success: false, holdReleaseStatus: 'not_applicable' };
    }

    const paymentIntentId = activePaymentIntentIdRef.current?.trim();

    try {
      await updateOrderStatus(targetOrderId, 'CANCELLED');

      const [, paymentResult] = await Promise.allSettled([
        markOrderFinancialCanceled(
          targetOrderId,
          `cancel_search:${targetOrderId}:${new Date().toISOString()}`,
        ),
        paymentIntentId
          ? cancelPaymentIntent({
              orderId: targetOrderId,
              paymentIntentId,
            })
          : Promise.resolve(null),
      ]);

      return {
        success: true,
        holdReleaseStatus:
          paymentIntentId ? (paymentResult.status === 'fulfilled' ? 'released' : 'pending') : 'not_applicable',
      };
    } catch {
      if (paymentIntentId) {
        await cancelPaymentIntent({
          orderId: targetOrderId,
          paymentIntentId,
        }).catch(() => undefined);
      }

      return { success: false, holdReleaseStatus: 'not_applicable' };
    } finally {
      if (activeOrderIdRef.current === targetOrderId) {
        activeOrderIdRef.current = null;
        activePaymentIntentIdRef.current = null;
      }
    }
  }, []);

  const clearOrderSubscription = useCallback(() => {
    if (orderSubscriptionRef.current) {
      orderSubscriptionRef.current.unsubscribe();
      orderSubscriptionRef.current = null;
    }
  }, []);

  const clearSearchTimeout = useCallback(() => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }
  }, []);

  const clearOrderPoll = useCallback(() => {
    if (orderPollRef.current) {
      clearInterval(orderPollRef.current);
      orderPollRef.current = null;
    }
  }, []);

  const clearHydrationTimeout = useCallback(() => {
    if (hydrationTimeoutRef.current) {
      clearTimeout(hydrationTimeoutRef.current);
      hydrationTimeoutRef.current = null;
    }
  }, []);

  const expireSearch = useCallback(async function expire(requestId: number): Promise<boolean> {
    if (searchRequestRef.current !== requestId || expiryInFlightRef.current === requestId) return false;
    const targetOrderId = activeOrderIdRef.current;
    if (!targetOrderId) return false;
    searchExpiredRef.current = true;
    expiryInFlightRef.current = requestId;
    try {
      const result = await expireSearchPayment({ orderId: targetOrderId, paymentIntentId: activePaymentIntentIdRef.current ?? undefined });
      if (searchRequestRef.current !== requestId || activeOrderIdRef.current !== targetOrderId) return false;
      if (result.outcome === 'assigned') {
        // Keep subscription/polling alive: the canonical driver claim won.
        searchExpiredRef.current = false;
        clearSearchTimeout();
        setError(null);
        setStatus('searching');
        return false;
      }
      if (result.outcome === 'not_due') {
        clearSearchTimeout();
        searchTimeoutRef.current = setTimeout(() => { void expire(requestId); }, Math.max(1000, Math.min(DRIVER_SEARCH_TIMEOUT_MS, result.retryAfterMs ?? 1000)));
        return false;
      }
      if (result.outcome !== 'released' && result.outcome !== 'no_payment') throw new Error('SEARCH_RELEASE_PENDING');
      clearSearchTimeout();
      clearOrderSubscription();
      clearOrderPoll();
      activeOrderIdRef.current = null;
      activePaymentIntentIdRef.current = null;
      searchExpiredRef.current = false;
      searchRequestRef.current += 1;
      setStatus('error');
      setError(result.outcome === 'released'
        ? 'No encontramos conductor. La retención fue liberada; tu banco puede tardar en reflejarla.'
        : 'No encontramos conductor en este momento. La solicitud fue cancelada.');
      return true;
    } catch {
      if (searchRequestRef.current !== requestId || activeOrderIdRef.current !== targetOrderId) return false;
      // Preserve both identifiers until Stripe confirms release. The scheduled
      // server recovery also handles a closed/offline passenger app.
      setStatus('error');
      setError('No encontramos conductor. Estamos verificando la liberación de tu retención y reintentaremos automáticamente.');
      expiryRetryCountRef.current += 1;
      clearSearchTimeout();
      const delay = Math.min(30_000, 5000 * 2 ** Math.min(expiryRetryCountRef.current - 1, 3));
      searchTimeoutRef.current = setTimeout(() => { void expire(requestId); }, delay);
      return false;
    } finally {
      if (expiryInFlightRef.current === requestId) expiryInFlightRef.current = null;
    }
  }, [clearOrderPoll, clearOrderSubscription, clearSearchTimeout]);

  // Cancelar suscripción en unmount para evitar memory leaks
  useEffect(
    () => () => {
      searchRequestRef.current += 1;
      clearOrderSubscription();
      clearSearchTimeout();
      clearOrderPoll();
      clearHydrationTimeout();
    },
    [clearOrderPoll, clearOrderSubscription, clearSearchTimeout, clearHydrationTimeout],
  );

  // Sincronizar ref del estado actual para evitar stale closures dentro de callbacks async.
  useEffect(() => {
    currentStatusRef.current = status;
  }, [status]);

  const startSearch = useCallback(
    async (params: SearchParams) => {
      if (!params.userId) {
        setStatus('error');
        setError('Debes iniciar sesión para pedir un viaje.');
        setDriver(null);
        setOrderId(null);
        setTrip(null);
        setAgreedFare(null);
        return;
      }

      // Evitar duplicados mientras exista viaje pendiente o activo
      if (activeOrderIdRef.current) {
        const cur = currentStatusRef.current;
        if (cur === 'searching' || cur === 'resolving_driver' || cur === 'driver_found' || cur === 'error') {
          if (__DEV__) console.warn('[useDriverSearch] startSearch bloqueado: viaje pendiente', activeOrderIdRef.current, cur);
          return;
        }
        // Si llegó aquí con activeOrderId pero status idle (estado inconsistente), limpiar previo
        const previousOrderId = activeOrderIdRef.current;
        activeOrderIdRef.current = null;
        void cancelOrderOnBackend(previousOrderId);
      }

      clearOrderSubscription();
      clearSearchTimeout();
      clearOrderPoll();
      const requestId = searchRequestRef.current + 1;
      searchRequestRef.current = requestId;

      setStatus('searching');
      setDriver(null);
      setOrderId(null);
      setTrip(null);
      setAgreedFare(null);
      setError(null);
      activePaymentIntentIdRef.current = params.paymentIntentId ?? null;
      searchExpiredRef.current = false;
      expiryRetryCountRef.current = 0;

      let createdTrip: CreateTripResponse | null = null;
      const scheduledFor = params.scheduledFor?.trim() || null;
      const normalizedScheduledFor = scheduledFor && !Number.isNaN(Date.parse(scheduledFor))
        ? new Date(scheduledFor).toISOString()
        : null;

      try {
        createdTrip = await createTrip({
          origin: { lat: params.originLatitude, lng: params.originLongitude },
          destination: { lat: params.destLatitude, lng: params.destLongitude },
          price: params.price,
          ...(normalizedScheduledFor ? { scheduledFor: normalizedScheduledFor } : {}),
        });

        if (searchRequestRef.current !== requestId) return;

        setTrip(createdTrip);
      } catch (err) {
        if (searchRequestRef.current !== requestId) return;

        // No bloquea la creación del Order en AppSync: el matching del conductor
        // depende de Order, no del endpoint de trips.
        const msg = errorToMessage(err);
        setError(`Trip API no disponible. Continuamos con Order en AppSync. Detalle: ${msg}`);
      }

      // Precio autoritativo del servidor: el backend aplica el piso tarifario (38 MXN).
      // Si la Trip API no respondió, usamos el precio local con el piso mínimo.
      const serverPrice = createdTrip?.price;
      const effectivePrice =
        typeof serverPrice === 'number' && Number.isFinite(serverPrice) && serverPrice > 0
          ? serverPrice
          : Math.max(SERVER_MIN_FARE_MXN, params.price);

      try {
        const createdOrder = await createOrder({
          userId: params.userId,
          passengerUsername: params.passengerUsername,
          type: params.serviceType,
          fareTotal: effectivePrice,
          distance: params.distanceKm,
          preferences: params.preferences,
          originAddress: params.originAddress,
          destAddress: params.destAddress,
          originDisplayName: params.originDisplayName,
          destDisplayName: params.destDisplayName,
          originLatitude: params.originLatitude,
          originLongitude: params.originLongitude,
          destLatitude: params.destLatitude,
          destLongitude: params.destLongitude,
          status: normalizedScheduledFor ? 'SCHEDULED' : 'PENDING',
          ...(normalizedScheduledFor ? { scheduledFor: normalizedScheduledFor } : {}),
        });

        if (searchRequestRef.current !== requestId) return;

        setOrderId(createdOrder.id);
        setAgreedFare(
          typeof createdOrder.fareTotal === 'number' && Number.isFinite(createdOrder.fareTotal)
            ? createdOrder.fareTotal
            : null,
        );
        activeOrderIdRef.current = createdOrder.id;

        try {
          const requestedCurrency = params.currency?.trim().toUpperCase() || 'MXN';
          // Monto autorizado basado en el precio autoritativo del servidor, no en el del cliente.
          const normalizedAuthorizedCents = Math.max(1, Math.round(effectivePrice * 100));
          const requestedPaymentProvider = params.paymentProvider?.trim().toUpperCase() === 'STRIPE'
            ? 'STRIPE'
            : 'CASH';

          if (requestedPaymentProvider === 'CASH') {
            await updateOrderFinancialState({
              orderId: createdOrder.id,
              paymentProvider: 'CASH',
              currency: requestedCurrency,
              amountAuthorizedCents: normalizedAuthorizedCents,
            });
          }

          let resolvedPaymentIntentId = params.paymentIntentId ?? null;
          let paymentIntentCreationFailed: Error | null = null;

          if (requestedPaymentProvider !== 'CASH' && !resolvedPaymentIntentId) {
            if (!params.paymentMethodId?.trim()) {
              paymentIntentCreationFailed = new Error('Selecciona una tarjeta guardada o usa efectivo antes de buscar conductor');
            } else {
              try {
                const paymentIntent = await createPaymentIntent({
                  orderId: createdOrder.id,
                  tripId: createdTrip?.tripId,
                  amountCents: normalizedAuthorizedCents,
                  currency: requestedCurrency,
                  customerId: params.customerId?.trim() || undefined,
                  paymentMethodId: params.paymentMethodId.trim(),
                });

                // El viaje NO debe crearse si la tarjeta no quedó autorizada.
                // Con capture_method=manual el único estado válido es requires_capture
                // (hold exitoso). Cualquier otro (requires_action/3DS, requires_payment_method,
                // requires_confirmation, canceled, etc.) significa que el cargo no pasó.
                const piStatus = paymentIntent.status?.trim() ?? '';
                if (piStatus === 'requires_capture' || piStatus === 'succeeded') {
                  resolvedPaymentIntentId = paymentIntent.paymentIntentId;
                } else if (piStatus === 'requires_action') {
                  paymentIntentCreationFailed = new Error(
                    'Tu tarjeta requiere autenticación (3DS) y no quedó autorizada. Selecciona otro método de pago o usa efectivo.',
                  );
                } else {
                  const detail = piStatus ? ` (estado: ${piStatus})` : '';
                  paymentIntentCreationFailed = new Error(
                    `La tarjeta no pasó la autorización${detail}. Selecciona otro método de pago o usa efectivo.`,
                  );
                }
              } catch (error) {
                if (error instanceof PaymentServiceError && error.code === 'STRIPE_RESOURCE_MISSING') {
                  await clearStoredStripeCustomerId(params.userId).catch(() => undefined);
                  setError('Tu método de pago guardado ya no es válido. Agrega uno nuevo e intenta de nuevo.');
                  setStatus('error');
                  await cancelOrderOnBackend(createdOrder.id).catch(() => undefined);
                  return;
                }
                if (error instanceof PaymentServiceError) {
                  const code = error.code ?? '';
                  if (code === 'STRIPE_AUTHENTICATION_REQUIRED') {
                    paymentIntentCreationFailed = new Error(
                      'Tu tarjeta requiere autenticación (3DS o CVV dinámico vigente) y el banco rechazó el cargo sin ella. Revisa el CVV actual en tu app bancaria, vuelve a agregar la tarjeta o selecciona otro método / usa efectivo.',
                    );
                    // No romper: cae al manejo común que cancela la orden
                  } else if (code === 'STRIPE_INCORRECT_CVC') {
                    paymentIntentCreationFailed = new Error(
                      'Tu tarjeta usa CVV dinámico que cambia a cada compra y el código guardado ya venció. Consulta el CVV actual en tu app bancaria, vuelve a agregar la tarjeta o usa otro método / efectivo.',
                    );
                  } else if (code === 'STRIPE_CARD_EXPIRED') {
                    paymentIntentCreationFailed = new Error(
                      'Tu tarjeta está vencida. Actualiza el método de pago o usa efectivo.',
                    );
                  } else if (code === 'STRIPE_INSUFFICIENT_FUNDS') {
                    paymentIntentCreationFailed = new Error(
                      'Sin fondos suficientes para autorizar el viaje. Selecciona otro método de pago o usa efectivo.',
                    );
                  } else if (code === 'STRIPE_CARD_DECLINED') {
                    paymentIntentCreationFailed = new Error(
                      `El banco rechazó la tarjeta (${error.message}). Selecciona otro método de pago o usa efectivo.`,
                    );
                  } else {
                    // Detecta CVV dinámico aunque el backend devuelva mensaje genérico
                    const raw = `${error.message} ${code}`.toLowerCase();
                    if (raw.includes('incorrect_cvc') || raw.includes('incorrect_cvv') || raw.includes('authentication_required') || raw.includes('cvc') || raw.includes('cvv')) {
                      paymentIntentCreationFailed = new Error(
                        'Tu tarjeta parece usar CVV dinámico o requiere autenticación y el banco no autorizó sin el código vigente. Revisa el CVV actual, vuelve a agregar la tarjeta o usa otro método / efectivo.',
                      );
                    } else {
                      paymentIntentCreationFailed = error instanceof Error ? error : new Error(errorToMessage(error));
                    }
                  }
                } else {
                  paymentIntentCreationFailed = error instanceof Error ? error : new Error(errorToMessage(error));
                }
              }
            }
          }

          if (paymentIntentCreationFailed) {
            await cancelOrderOnBackend(createdOrder.id).catch(() => undefined);
            clearSearchTimeout();
            clearOrderPoll();
            clearOrderSubscription();

            if (searchRequestRef.current !== requestId) return;

            setTrip(null);
            setOrderId(null);
            setAgreedFare(null);
            setStatus('error');
            const baseMsg = errorToMessage(paymentIntentCreationFailed);
            const lower = baseMsg.toLowerCase();
            const hasGuidance =
              lower.includes('efectivo') || lower.includes('otro método') || lower.includes('otra tarjeta');
            const guidance = hasGuidance
              ? baseMsg
              : `${baseMsg} Selecciona otro método de pago o usa efectivo. El viaje no se creó.`;
            setError(`No se pudo autorizar el pago con Stripe. ${guidance}`);
            return;
          }

          activePaymentIntentIdRef.current = resolvedPaymentIntentId;

          await initializeOrderFinancialState({
            orderId: createdOrder.id,
            paymentIntentId: resolvedPaymentIntentId,
            amountAuthorizedCents: normalizedAuthorizedCents,
            currency: requestedCurrency,
            paymentProvider: requestedPaymentProvider,
            idempotencyKey: `order_init_financial:${createdOrder.id}`,
          });
        } catch {
          // no-op: la búsqueda de conductor no se bloquea por falla de sync financiero.
        }

        if (searchRequestRef.current !== requestId) return;

        if (createdTrip?.tripId) {
          void linkOrderToTrip(createdOrder.id, createdTrip.tripId);
        }

        if (createdOrder.status === 'SCHEDULED') {
          clearSearchTimeout();
          clearOrderPoll();
          clearOrderSubscription();
          activeOrderIdRef.current = null;
          setStatus('idle');
          setError(null);
          return;
        }

        const syncAssignedDriver = async (updatedOrder: Order | null) => {
          if (searchRequestRef.current !== requestId || !updatedOrder) return;

          const shouldPromote =
            updatedOrder.status === 'ACCEPTED' ||
            updatedOrder.status === 'ARRIVED' ||
            updatedOrder.status === 'IN_PROGRESS' ||
            updatedOrder.status === 'COMPLETED';

          if (typeof updatedOrder.fareTotal === 'number' && Number.isFinite(updatedOrder.fareTotal)) {
            setAgreedFare(updatedOrder.fareTotal);
          }

          if (!shouldPromote) return;

          // Evitar transiciones duplicadas si ya estamos resolviendo o ya mostramos al conductor.
          if (currentStatusRef.current === 'resolving_driver' || currentStatusRef.current === 'driver_found') {
            return;
          }

          let hydratedOrder = updatedOrder;
          try {
            const latestOrder = await getOrderById(updatedOrder.id);
            if (latestOrder) {
              hydratedOrder = latestOrder;
            }
          } catch (err) {
            console.warn('[GDX][useDriverSearch] getOrderById falló, usando payload del evento:', errorToMessage(err));
          }

          if (searchRequestRef.current !== requestId) return;

          if (!hydratedOrder.carId) {
            console.warn('[GDX][useDriverSearch] Order sin carId, no se puede hidratar conductor');
            return;
          }

          // Cancelar suscripción y timeouts: ya no necesitamos más eventos del Order.
          // Mantenemos activeOrderIdRef para permitir cancelación manual durante la hidratación.
          clearOrderSubscription();
          clearSearchTimeout();
          clearOrderPoll();

          // Mostrar estado intermedio mientras se hidrata el perfil del conductor.
          setStatus('resolving_driver');

          // Hidratación con reintentos: getCar + getProviderByUserId
          // Los errores se loguean explícitamente; no se avanza a driver_found sin datos mínimos.
          const log = (msg: string, extra?: unknown) => {
            if (extra !== undefined) {
              console.warn(`[GDX][useDriverSearch] ${msg}`, extra);
            } else {
              console.warn(`[GDX][useDriverSearch] ${msg}`);
            }
          };

          const fetchCar = async (): Promise<Awaited<ReturnType<typeof getCarById>> | null> => {
            try {
              return await getCarById(hydratedOrder.carId!);
            } catch (err) {
              log(`getCar(${hydratedOrder.carId}) falló`, errorToMessage(err));
              return null;
            }
          };

          const fetchProvider = async (userId: string): Promise<Awaited<ReturnType<typeof getProviderByUserId>> | null> => {
            try {
              return await getProviderByUserId(userId);
            } catch (err) {
              log(`getProvider(${userId}) falló`, errorToMessage(err));
              return null;
            }
          };

          let carData: Awaited<ReturnType<typeof getCarById>> | null = null;
          let providerData: Awaited<ReturnType<typeof getProviderByUserId>> | null = null;
          let lastError: string | null = null;

          for (let attempt = 1; attempt <= HYDRATION_MAX_ATTEMPTS; attempt++) {
            if (searchRequestRef.current !== requestId) return;

            if (!carData) {
              carData = await fetchCar();
            }
            if (searchRequestRef.current !== requestId) return;

            if (carData?.userId && !providerData) {
              providerData = await fetchProvider(carData.userId);
            }
            if (searchRequestRef.current !== requestId) return;

            // Validar relación: Order.carId → Car.userId → Provider.id (Provider.userId debe coincidir)
            if (providerData && carData && providerData.userId !== carData.userId) {
              log(`inconsistencia: Provider.userId (${providerData.userId}) !== Car.userId (${carData.userId})`);
              lastError = `Inconsistencia de perfil: Provider.userId !== Car.userId`;
              providerData = null;
            }

            // Validar datos obligatorios: solo nombre es bloqueante; modelo/placa son opcionales (se muestran como pendiente si faltan)
            const hasName = !!(providerData?.username || providerData?.email);
            const hasModel = !!providerData?.vehicleModel?.trim();
            const hasPlate = !!providerData?.vehiclePlate?.trim();

            if (carData && providerData && hasName) {
              // Validación final de consistencia antes de aceptar
              if (providerData.userId !== carData.userId) {
                lastError = `Inconsistencia de perfil: Provider.userId !== Car.userId`;
                log(lastError);
                providerData = null;
              } else {
                if (!hasModel) log(`advertencia: vehicleModel vacío para ${providerData.userId}`);
                if (!hasPlate) log(`advertencia: vehiclePlate vacío para ${providerData.userId} — se mostrará como pendiente`);
                log(`hidratación OK en intento ${attempt}/${HYDRATION_MAX_ATTEMPTS}`);
                lastError = null;
                break;
              }
            }

            const missing: string[] = [];
            if (!carData) missing.push('Car');
            else if (!carData.userId) missing.push('car.userId');
            if (!providerData) missing.push('Provider');
            else {
              if (!hasName) missing.push('username');
              if (providerData.userId !== carData?.userId) missing.push('userId mismatch');
            }
            if (!lastError || !lastError.includes('Inconsistencia')) {
              lastError = `Datos faltantes: ${missing.join(', ') || 'desconocido'}`;
            }
            log(`intento ${attempt}/${HYDRATION_MAX_ATTEMPTS} incompleto. ${lastError}`);

            if (attempt < HYDRATION_MAX_ATTEMPTS) {
              await new Promise<void>((resolve) => {
                clearHydrationTimeout();
                hydrationTimeoutRef.current = setTimeout(resolve, HYDRATION_RETRY_DELAY_MS);
              });
            }
          }

          if (searchRequestRef.current !== requestId) return;

          if (!carData) {
            log(`hidratación FALLÓ tras ${HYDRATION_MAX_ATTEMPTS} intentos: carData=${!!carData}, providerData=${!!providerData}`);
            setError(
              'Error de conexión temporal',
            );
            setStatus('error');
            // Conservar activeOrderIdRef para permitir reintento del mismo viaje (no limpiar)
            return;
          }

          if (!providerData) {
            log(`advertencia: Provider null para Car.userId=${carData.userId}, usando fallback Car`);
          } else if (providerData.userId !== carData.userId) {
            log(`hidratación FALLÓ: Provider.userId (${providerData.userId}) !== Car.userId (${carData.userId})`);
            setError('Error de conexión temporal');
            setStatus('error');
            return;
          }

          // Una vez resueltos los datos, el Order ya no es cancelable desde el flujo de búsqueda.
          activeOrderIdRef.current = null;

          const driverId = carData.userId ?? hydratedOrder.carId ?? 'conductor';
          const driverName = toDriverDisplayName([
            providerData?.username,
            providerData?.email,
            carData.user?.username,
          ]);
          const etaMinutes =
            carData.latitude != null && carData.longitude != null
              ? calculateEtaMinutes(
                  carData.latitude,
                  carData.longitude,
                  params.originLatitude,
                  params.originLongitude,
                )
              : null;

          const assignedDriver: DriverInfo = {
            id: driverId,
            name: driverName,
            rating: null,
            vehicleType: normalizeVehicleTierLabel(
              providerData?.vehicleTier ?? carData.type ?? params.serviceType,
            ),
            licensePlate: providerData?.vehiclePlate?.trim() ?? '',
            vehicleModel: providerData?.vehicleModel ?? null,
            eta: etaMinutes,
            carId: hydratedOrder.carId ?? '',
            latitude: carData.latitude ?? null,
            longitude: carData.longitude ?? null,
            heading: carData.heading ?? null,
            profilePhotoUri: providerData?.profilePhotoUri ?? null,
          };

          if (__DEV__) {
            console.log('[GDX][useDriverSearch] assignedDriver =', {
              rawPlate: providerData?.vehiclePlate,
              rawModel: providerData?.vehicleModel,
              normalized: assignedDriver,
            });
          }

          if (lastError) {
            log(`mostrando driver con datos parciales: ${lastError}`);
          }

          if (searchRequestRef.current !== requestId) return;

          setDriver(assignedDriver);
          setStatus('driver_found');
        };

        // Start the search deadline after payment preparation. This avoids
        // discarding an Order/PaymentIntent that is still being created.
        searchTimeoutRef.current = setTimeout(() => { void expireSearch(requestId); }, DRIVER_SEARCH_TIMEOUT_MS);

        orderSubscriptionRef.current = subscribeToOrder(createdOrder.id, (updatedOrder) => {
          void syncAssignedDriver(updatedOrder);
        });

        orderPollRef.current = setInterval(() => {
          if (searchRequestRef.current !== requestId) return;
          void getOrderStatusById(createdOrder.id)
            .then((updatedOrder) => syncAssignedDriver(updatedOrder))
            .catch((err) => {
              if (__DEV__) console.warn('[GDX] useDriverSearch: poll error:', err);
            });
        }, ORDER_SYNC_POLL_MS);

        void getOrderStatusById(createdOrder.id)
          .then((updatedOrder) => syncAssignedDriver(updatedOrder))
          .catch((err) => {
            if (__DEV__) console.warn('[GDX] useDriverSearch: initial poll error:', err);
          });
      } catch (err) {
        if (searchRequestRef.current !== requestId) return;

        clearSearchTimeout();
        clearOrderPoll();
        void cancelOrderOnBackend(activeOrderIdRef.current);

        const msg = errorToMessage(err);
        setError(msg);
        setStatus('error');
      }
    },
    [cancelOrderOnBackend, clearOrderPoll, clearOrderSubscription, clearSearchTimeout, clearHydrationTimeout, expireSearch],
  );

  const retrySearch = useCallback(async () => {
    const orderId = activeOrderIdRef.current;
    if (!orderId) {
      setError('No hay viaje activo para reintentar');
      setStatus('error');
      return;
    }
    if (currentStatusRef.current === 'searching' || currentStatusRef.current === 'resolving_driver') {
      return;
    }
    const requestId = searchRequestRef.current;
    setStatus('resolving_driver');
    setError(null);

    const log = (msg: string, extra?: unknown) => {
      if (extra !== undefined) console.warn(`[GDX][useDriverSearch][retry] ${msg}`, extra);
      else console.warn(`[GDX][useDriverSearch][retry] ${msg}`);
    };

    let hydratedOrder: Order | null = null;
    try {
      hydratedOrder = await getOrderById(orderId);
      if (!hydratedOrder) {
        hydratedOrder = await getOrderStatusById(orderId) as Order | null;
      }
    } catch (err) {
      log('getOrderById falló', errorToMessage(err));
      setError('Error de conexión temporal');
      setStatus('error');
      return;
    }

    if (!hydratedOrder || !hydratedOrder.carId) {
      log('Order sin carId en retry', hydratedOrder);
      setError('Error de conexión temporal');
      setStatus('error');
      return;
    }

    if (hydratedOrder.status !== 'ACCEPTED' && hydratedOrder.status !== 'ARRIVED' && hydratedOrder.status !== 'IN_PROGRESS' && hydratedOrder.status !== 'COMPLETED') {
      log('Order no aceptado en retry', hydratedOrder.status);
      setError('Error de conexión temporal');
      setStatus('error');
      return;
    }

    const fetchCar = async (): Promise<Awaited<ReturnType<typeof getCarById>> | null> => {
      try {
        return await getCarById(hydratedOrder!.carId!);
      } catch (err) {
        log(`getCar(${hydratedOrder!.carId}) falló`, errorToMessage(err));
        return null;
      }
    };
    const fetchProvider = async (userId: string): Promise<Awaited<ReturnType<typeof getProviderByUserId>> | null> => {
      try {
        return await getProviderByUserId(userId);
      } catch (err) {
        log(`getProvider(${userId}) falló`, errorToMessage(err));
        return null;
      }
    };

    let carData: Awaited<ReturnType<typeof getCarById>> | null = null;
    let providerData: Awaited<ReturnType<typeof getProviderByUserId>> | null = null;
    let lastError: string | null = null;

    for (let attempt = 1; attempt <= HYDRATION_MAX_ATTEMPTS; attempt++) {
      if (searchRequestRef.current !== requestId) return;
      if (!carData) carData = await fetchCar();
      if (searchRequestRef.current !== requestId) return;
      if (carData?.userId && !providerData) providerData = await fetchProvider(carData.userId);
      if (searchRequestRef.current !== requestId) return;

      if (providerData && carData && providerData.userId !== carData.userId) {
        log(`inconsistencia: Provider.userId (${providerData.userId}) !== Car.userId (${carData.userId})`);
        lastError = `Inconsistencia de perfil: Provider.userId !== Car.userId`;
        providerData = null;
      }

      const hasName = !!(providerData?.username || providerData?.email);

      if (carData && providerData && hasName) {
        if (providerData.userId !== carData.userId) {
          lastError = `Inconsistencia de perfil: Provider.userId !== Car.userId`;
          log(lastError);
          providerData = null;
        } else {
          const hasModel = !!providerData?.vehicleModel?.trim();
          const hasPlate = !!providerData?.vehiclePlate?.trim();
          if (!hasModel) log(`advertencia retry: vehicleModel vacío para ${providerData.userId}`);
          if (!hasPlate) log(`advertencia retry: vehiclePlate vacío para ${providerData.userId} — se mostrará como pendiente`);
          log(`hidratación OK en intento ${attempt}/${HYDRATION_MAX_ATTEMPTS}`);
          lastError = null;
          break;
        }
      }

      const missing: string[] = [];
      if (!carData) missing.push('Car');
      else if (!carData.userId) missing.push('car.userId');
      if (!providerData) missing.push('Provider');
      else {
        if (!hasName) missing.push('username');
        if (providerData.userId !== carData?.userId) missing.push('userId mismatch');
      }
      if (!lastError || !lastError.includes('Inconsistencia')) {
        lastError = `Datos faltantes: ${missing.join(', ') || 'desconocido'}`;
      }
      log(`intento ${attempt}/${HYDRATION_MAX_ATTEMPTS} incompleto. ${lastError}`);
      if (attempt < HYDRATION_MAX_ATTEMPTS) {
        await new Promise<void>((resolve) => {
          clearHydrationTimeout();
          hydrationTimeoutRef.current = setTimeout(resolve, HYDRATION_RETRY_DELAY_MS);
        });
      }
    }

    if (searchRequestRef.current !== requestId) return;

    if (!carData) {
      log(`hidratación FALLÓ en retry tras ${HYDRATION_MAX_ATTEMPTS} intentos: carData missing`);
      setError('Error de conexión temporal');
      setStatus('error');
      return;
    }

    if (!providerData) {
      log(`advertencia retry: Provider null para ${carData.userId}, usando fallback Car`);
    } else if (providerData.userId !== carData.userId) {
      log(`hidratación FALLÓ: Provider.userId (${providerData.userId}) !== Car.userId (${carData.userId})`);
      setError('Error de conexión temporal');
      setStatus('error');
      return;
    }

    // Éxito: construir DriverInfo y transicionar a driver_found, conservar seguimiento
    activeOrderIdRef.current = null;
    const driverName = toDriverDisplayName([providerData?.username, providerData?.email, carData.user?.username]);
    const etaMinutes = carData.latitude != null && carData.longitude != null
      ? calculateEtaMinutes(carData.latitude, carData.longitude, hydratedOrder.originLatitude ?? 0, hydratedOrder.originLongitude ?? 0)
      : null;

    const assignedDriver: DriverInfo = {
      id: carData.userId ?? hydratedOrder.carId ?? 'conductor',
      name: driverName,
      rating: null,
      vehicleType: normalizeVehicleTierLabel(providerData?.vehicleTier ?? carData.type ?? 'Go Taxi'),
      licensePlate: providerData?.vehiclePlate?.trim() ?? '',
      vehicleModel: providerData?.vehicleModel ?? null,
      eta: etaMinutes,
      carId: hydratedOrder.carId ?? '',
      latitude: carData.latitude ?? null,
      longitude: carData.longitude ?? null,
      heading: carData.heading ?? null,
      profilePhotoUri: providerData?.profilePhotoUri ?? null,
    };

    if (__DEV__) {
      console.log('[GDX][useDriverSearch][retry] assignedDriver =', {
        rawPlate: providerData?.vehiclePlate,
        rawModel: providerData?.vehicleModel,
        normalized: assignedDriver,
      });
    }

    setDriver(assignedDriver);
    setStatus('driver_found');
  }, [clearHydrationTimeout]);

  const cancelSearch = useCallback(async () => {
    if (searchExpiredRef.current && activeOrderIdRef.current) {
      const hadHold = Boolean(activePaymentIntentIdRef.current);
      const released = await expireSearch(searchRequestRef.current);
      if (!released) return { success: false, holdReleaseStatus: 'pending' as const };
      return { success: true, holdReleaseStatus: hadHold ? 'released' as const : 'not_applicable' as const };
    }
    const result = await cancelOrderOnBackend(activeOrderIdRef.current);
    clearOrderSubscription();
    clearSearchTimeout();
    clearOrderPoll();
    clearHydrationTimeout();
    searchRequestRef.current += 1;
    activeOrderIdRef.current = null;
    activePaymentIntentIdRef.current = null;
    setStatus('idle');
    setDriver(null);
    setOrderId(null);
    setTrip(null);
    setAgreedFare(null);
    setError(null);
    return result;
  }, [cancelOrderOnBackend, clearOrderPoll, clearOrderSubscription, clearSearchTimeout, clearHydrationTimeout, expireSearch]);

  return { status, driver, orderId, trip, agreedFare, error,
    isReleasePending: searchExpiredRef.current && Boolean(activeOrderIdRef.current),
    startSearch, cancelSearch, retrySearch };
};
