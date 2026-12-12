/**
 * useActiveTrip — Máquina de estados para un viaje activo.
 *
 * Responsabilidades:
 *  1. Suscribe al Order en tiempo real (AppSync) para detectar cambios de status.
 *  2. Suscribe al Car del conductor en tiempo real para obtener GPS real.
 *  3. Deriva la fase del viaje a partir del estado real del Order.
 *  4. Expone `cancelTrip()` que actualiza Order.status = CANCELLED en DynamoDB.
 *
 * Memory safety: todas las suscripciones se limpian en el cleanup.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  subscribeToOrder,
  subscribeToCarPosition,
  getOrderById,
  getOrderStatusById,
  updateOrderStatus,
} from '../services/amplifyDataService';
import type { Order, OrderStatus } from '../services/amplifyDataService';
import {
  markOrderFinancialCanceled,
  recordOrderCancellationPenaltyCapture,
  recordOrderCashPaymentCapture,
  recordOrderPaymentCapture,
} from '../services/financialLedgerService';
import {
  cancelPaymentIntent,
  captureCancellationPenaltyPaymentIntent,
  capturePaymentIntent,
} from '../services/paymentIntentService';
import type { DriverInfo } from '../types/driver';

const ORDER_SYNC_POLL_MS = 3_000;

// ─── Tipos públicos ───────────────────────────────────────────────────────────

export interface DriverPosition {
  latitude: number;
  longitude: number;
}

export type ActiveTripPhase =
  | 'driver_coming'   // ACCEPTED — conductor en camino al origen
  | 'driver_arrived'  // ACCEPTED — conductor llegó al origen
  | 'in_progress'     // ACCEPTED — viaje en curso
  | 'completed'       // COMPLETED
  | 'cancelled'       // CANCELLED
  | 'error';

export type CancelTripPaymentOutcome = 'released' | 'pending' | 'penalized' | 'not_applicable';

export interface CancelTripResult {
  success: boolean;
  paymentOutcome: CancelTripPaymentOutcome;
}

export type CapturePaymentResult = 'success' | 'already_captured' | 'no_pi' | 'failed';

export interface UseActiveTripResult {
  phase: ActiveTripPhase;
  driverPosition: DriverPosition | null;
  order: Order | null;
  cancelTrip: () => Promise<CancelTripResult>;
  isCancelling: boolean;
  capturePayment: (totalCents: number, tipCents?: number) => Promise<CapturePaymentResult>;
}

interface UseActiveTripParams {
  orderId: string;
  driver: DriverInfo;
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  paymentIntentId?: string | null;
}

const phaseFromOrderStatus = (status: OrderStatus | null | undefined): ActiveTripPhase => {
  switch (status) {
    case 'ARRIVED':
      return 'driver_arrived';
    case 'IN_PROGRESS':
      return 'in_progress';
    case 'COMPLETED':
      return 'completed';
    case 'CANCELLED':
      return 'cancelled';
    case 'PENDING':
    case 'ACCEPTED':
    default:
      return 'driver_coming';
  }
};

// ─── Hook ─────────────────────────────────────────────────────────────────────

export const useActiveTrip = ({
  orderId,
  driver,
  origin: _origin,
  destination: _destination,
  paymentIntentId: initialPaymentIntentId,
}: UseActiveTripParams): UseActiveTripResult => {
  const [phase, setPhase] = useState<ActiveTripPhase>('driver_coming');
  const [driverPosition, setDriverPosition] = useState<DriverPosition | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [captureRetryTick, setCaptureRetryTick] = useState(0);
  const paymentCaptureAttemptedRef = useRef<string | null>(null);
  const paymentCaptureRetryCountRef = useRef<Record<string, number>>({});
  const paymentCaptureRetryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cashCaptureAttemptedRef = useRef<string | null>(null);

  const orderPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearOrderPoll = useCallback(() => {
    if (orderPollRef.current) {
      clearInterval(orderPollRef.current);
      orderPollRef.current = null;
    }
  }, []);

  const clearPaymentCaptureRetry = useCallback(() => {
    if (paymentCaptureRetryTimeoutRef.current) {
      clearTimeout(paymentCaptureRetryTimeoutRef.current);
      paymentCaptureRetryTimeoutRef.current = null;
    }
  }, []);

  const schedulePaymentCaptureRetry = useCallback((paymentIntentId: string) => {
    const currentRetryCount = paymentCaptureRetryCountRef.current[paymentIntentId] ?? 0;
    if (currentRetryCount >= 5) {
      return;
    }

    paymentCaptureRetryCountRef.current[paymentIntentId] = currentRetryCount + 1;
    clearPaymentCaptureRetry();
    paymentCaptureRetryTimeoutRef.current = setTimeout(() => {
      paymentCaptureAttemptedRef.current = null;
      setCaptureRetryTick((value) => value + 1);
    }, 2500);
  }, [clearPaymentCaptureRetry]);

  // ── Suscripción real al Order ─────────────────────────────────────────────
  useEffect(() => {
    const syncOrder = (updatedOrder: Order | null) => {
      setOrder(updatedOrder);
      const status = updatedOrder?.status as OrderStatus | undefined;
      setPhase(phaseFromOrderStatus(status));
    };

    // Actualiza solo la fase desde el poll de campos mínimos (no sobreescribe
    // `order` completo, que contiene los datos de pago necesarios para la captura).
    const syncPhaseOnly = (partial: Order | null) => {
      const status = partial?.status as OrderStatus | undefined;
      setPhase(phaseFromOrderStatus(status));
    };

    const sub = subscribeToOrder(orderId, (updatedOrder) => {
      syncOrder(updatedOrder);
    });

    orderPollRef.current = setInterval(() => {
      getOrderStatusById(orderId)
        .then((partial) => syncPhaseOnly(partial))
        .catch((err) => {
          if (__DEV__) console.warn('[GDX] useActiveTrip: poll error:', err);
        });
    }, ORDER_SYNC_POLL_MS);

    getOrderById(orderId)
      .then((updatedOrder) => syncOrder(updatedOrder))
      .catch(() => {
        // noop
      });

    return () => {
      sub.unsubscribe();
      clearOrderPoll();
      clearPaymentCaptureRetry();
    };
  }, [clearOrderPoll, clearPaymentCaptureRetry, orderId]);

  // ── Suscripción real al GPS del conductor via Car ────────────────────────
  useEffect(() => {
    if (!driver.carId) return;

    const sub = subscribeToCarPosition(driver.carId, (car) => {
      if (!car) return;
      if (car.latitude == null || car.longitude == null) return;

      setDriverPosition({
        latitude: car.latitude,
        longitude: car.longitude,
      });
    });

    return () => sub.unsubscribe();
  }, [driver.carId]);

  // ── Cancelar viaje ────────────────────────────────────────────────────────
  const cancelTrip = useCallback(async (): Promise<CancelTripResult> => {
    if (isCancelling || phase === 'completed' || phase === 'cancelled') {
      return { success: false, paymentOutcome: 'not_applicable' };
    }
    setIsCancelling(true);
    try {
      await updateOrderStatus(orderId, 'CANCELLED');
      const normalizedProvider = order?.paymentProvider?.trim().toUpperCase() ?? 'STRIPE';
      const paymentIntentId = order?.paymentIntentId?.trim() || initialPaymentIntentId?.trim();

      if (phase === 'in_progress' && normalizedProvider !== 'CASH' && paymentIntentId) {
        try {
          const penaltyResponse = await captureCancellationPenaltyPaymentIntent({
            orderId,
            paymentIntentId,
          });

          const capturedAmount = penaltyResponse.amountCapturedCents;
          if (typeof capturedAmount === 'number' && capturedAmount > 0) {
            await recordOrderCancellationPenaltyCapture({
              orderId,
              paymentIntentId,
              amountCapturedCents: capturedAmount,
              idempotencyKey: `cancel_penalty:${orderId}:${new Date().toISOString()}`,
              currency: penaltyResponse.currency ?? order?.currency ?? 'MXN',
            });
          }

          setPhase('cancelled');
          return { success: true, paymentOutcome: 'penalized' };
        } catch {
          setPhase('cancelled');
          return { success: true, paymentOutcome: 'pending' };
        }
      }

      const resolvedPaymentIntentId = order?.paymentIntentId?.trim() || initialPaymentIntentId?.trim();
      let paymentOutcome: CancelTripPaymentOutcome = 'not_applicable';

      const settleResults = await Promise.allSettled([
        markOrderFinancialCanceled(orderId, `cancel_trip:${orderId}:${new Date().toISOString()}`),
        resolvedPaymentIntentId
          ? cancelPaymentIntent({
              orderId,
              paymentIntentId: resolvedPaymentIntentId,
            })
          : Promise.resolve(null),
      ]);

      if (resolvedPaymentIntentId) {
        const paymentResult = settleResults[1];
        paymentOutcome = paymentResult.status === 'fulfilled' ? 'released' : 'pending';
      }

      // Se mantiene setPhase local para respuesta inmediata,
      // pero la subscripción seguirá sincronizando estado real.
      setPhase('cancelled');
      return { success: true, paymentOutcome };
    } catch {
      return { success: false, paymentOutcome: 'not_applicable' };
    } finally {
      setIsCancelling(false);
    }
  }, [initialPaymentIntentId, isCancelling, order, orderId, phase]);

  // ── Manual capture (triggered by tip confirm / skip) ──────────────────────
  const capturePayment = useCallback(async (
    totalCents: number,
    tipCents?: number,
  ): Promise<CapturePaymentResult> => {
    if (!order) {
      console.warn('[useActiveTrip][capturePayment] no order');
      return 'failed';
    }

    const paymentIntentId = order.paymentIntentId?.trim() || initialPaymentIntentId?.trim();
    if (!paymentIntentId) {
      console.warn('[useActiveTrip][capturePayment] no PI');
      return 'no_pi';
    }

    if (order.paymentStatus === 'CAPTURED') {
      if (__DEV__) console.log('[useActiveTrip][capturePayment] already captured:', paymentIntentId);
      return 'already_captured';
    }

    paymentCaptureAttemptedRef.current = paymentIntentId;

    const amountToCaptureCents = Math.max(1, totalCents);
    if (__DEV__) {
      console.log('[useActiveTrip][capturePayment] capturing:', {
        orderId, paymentIntentId, amountCents: amountToCaptureCents, tipCents,
      });
    }

    try {
      await capturePaymentIntent({
        orderId: order.id,
        paymentIntentId,
        amountToCaptureCents,
        tipCents: tipCents && tipCents > 0 ? tipCents : undefined,
      });

      // Record the capture in the financial ledger
      try {
        await recordOrderPaymentCapture({
          orderId: order.id,
          paymentIntentId,
          amountCapturedCents: amountToCaptureCents,
          idempotencyKey: `capture:${order.id}:${Date.now()}`,
          currency: 'MXN',
        });
      } catch {
        // Ledger update failure should not block success
        if (__DEV__) console.warn('[useActiveTrip][capturePayment] ledger update failed');
      }

      if (__DEV__) console.log('[useActiveTrip][capturePayment] success:', paymentIntentId);
      return 'success';
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.warn('[useActiveTrip][capturePayment] failed:', { paymentIntentId, error: message });
      return 'failed';
    }
  }, [initialPaymentIntentId, order, orderId]);

  // ── Auto-capture for cash and fallback (skipped for Stripe — handled by tip flow) ──
  useEffect(() => {
    if (!order) {
      if (__DEV__) console.log('[useActiveTrip][capture] order is null, skipping');
      return;
    }
    if (phase !== 'completed') {
      return;
    }

    const normalizedProvider = order.paymentProvider?.trim().toUpperCase() ?? 'STRIPE';

    // For CASH, record immediately
    if (normalizedProvider === 'CASH') {
      const amountToCaptureCents =
        order.amountAuthorizedCents ??
        Math.max(1, Math.round((order.fareTotal ?? 0) * 100));

      if (cashCaptureAttemptedRef.current === order.id) return;
      cashCaptureAttemptedRef.current = order.id;

      recordOrderCashPaymentCapture({
        orderId: order.id,
        amountCapturedCents: amountToCaptureCents,
        idempotencyKey: `cash_capture:${order.id}`,
      }).catch(() => {
        // Si falla el registro del balance en efectivo, el viaje sigue cerrado.
      });

      return;
    }

    // For Stripe, skip auto-capture — let the tip flow handle it
    // The cron safety net captures within 5 min if user never confirms
    if (__DEV__) {
      console.log('[useActiveTrip][capture] Stripe payment pending tip confirmation');
    }
  }, [captureRetryTick, initialPaymentIntentId, order, phase, schedulePaymentCaptureRetry]);

  return { phase, driverPosition, order, cancelTrip, isCancelling, capturePayment };
};
