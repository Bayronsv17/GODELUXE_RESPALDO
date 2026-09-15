import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { Car, Order, VehicleTier } from '../types';
import { declineDriverOffer, DriverApiError, listDriverOffers } from '../services/driverApiService';
import {
  clearPendingOrderPush,
  consumePendingOrderPush,
  registerOrderPushListener,
} from '../services/pushNotificationService';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import { useOrderStore } from '../store/useOrderStore';
import { logOrderDiagnostic } from '../utils/secureDiagnostics';
import { isPendingOfferFresh, pendingOfferExpiresAt } from '../utils/orderDiscovery';

import { withinPickupRadius } from '../utils/pickupRadius';

const OFFER_POLL_MS = 5_000;

interface DriverPosition {
  latitude: number;
  longitude: number;
}

interface UseOrderDiscoveryOptions {
  enabled: boolean;
  activeOrder: Order | null;
  car: Car | null;
  driverLocation?: DriverPosition | null;
  vehicleTier?: VehicleTier;
  onAvailabilityConflict?: (signal: AbortSignal) => Promise<void>;
}

const commandKey = (kind: string, orderId: string, carId: string) =>
  `${kind}:${orderId}:${carId}:${Date.now()}`;

export const useOrderDiscovery = ({
  enabled,
  activeOrder,
  car,
  driverLocation,
  vehicleTier,
  onAvailabilityConflict,
}: UseOrderDiscoveryOptions) => {
  const isConnected = useOfflineQueueStore(state => state.isConnected);
  const ordersQueue = useOrderStore(state => state.ordersQueue);
  const setOrdersQueue = useOrderStore(state => state.setOrdersQueue);
  const declineOrder = useOrderStore(state => state.declineOrder);
  const [hasDiscoveryError, setHasDiscoveryError] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const locationRef = useRef(driverLocation);
  locationRef.current = driverLocation;
  const recoveryRef = useRef(onAvailabilityConflict);
  recoveryRef.current = onAvailabilityConflict;
  const hasLocation = Boolean(driverLocation);

  const refreshOffers = useCallback(async () => {
    if (
      !enabled ||
      !isConnected ||
      activeOrder ||
      !car?.id ||
      !vehicleTier ||
      !locationRef.current ||
      controllerRef.current
    ) return;

    const generation = generationRef.current;
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const page = await listDriverOffers({
        carId: car.id,
        vehicleTier,
        latitude: locationRef.current.latitude,
        longitude: locationRef.current.longitude,
        limit: 25,
        signal: controller.signal,
      });
      if (controller.signal.aborted || generation !== generationRef.current || useOrderStore.getState().activeOrder) return;
      setHasDiscoveryError(false);
      const freshOffers = page.items.filter(order => isPendingOfferFresh(order) && withinPickupRadius(
        locationRef.current?.latitude, locationRef.current?.longitude, order.originLatitude, order.originLongitude,
      ));
      setOrdersQueue(freshOffers);
      logOrderDiagnostic('driver_offers_refreshed', { count: freshOffers.length, discarded: page.items.length - freshOffers.length });
    } catch (error) {
      if (controller.signal.aborted || generation !== generationRef.current || useOrderStore.getState().activeOrder) return;
      setHasDiscoveryError(true);
      setOrdersQueue([]);
      logOrderDiagnostic('driver_offers_refresh_failed', {
        message: error instanceof Error ? error.message : 'unknown',
        ...(error instanceof DriverApiError ? {
          code: error.code,
          status: error.status,
          requestId: error.requestId,
        } : {}),
      });
      if (error instanceof DriverApiError && error.code === 'DRIVER_NOT_AVAILABLE') {
        try {
          await recoveryRef.current?.(controller.signal);
        } catch (recoveryError) {
          logOrderDiagnostic('driver_availability_recovery_failed', {
            message: recoveryError instanceof Error ? recoveryError.message : 'unknown',
          });
        }
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, [activeOrder, car?.id, enabled, isConnected, setOrdersQueue, vehicleTier]);

  useEffect(() => {
    const queue = useOrderStore.getState().ordersQueue;
    const nearby = queue.filter(order => withinPickupRadius(
      driverLocation?.latitude, driverLocation?.longitude, order.originLatitude, order.originLongitude,
    ));
    if (nearby.length !== queue.length) setOrdersQueue(nearby);
  }, [driverLocation?.latitude, driverLocation?.longitude, setOrdersQueue]);

  // Expire visible cards even if a network request hangs or no push arrives.
  useEffect(() => {
    if (!ordersQueue.length) return;
    const expires = Math.min(...ordersQueue.map(pendingOfferExpiresAt));
    const timeout = setTimeout(() => {
      setOrdersQueue(useOrderStore.getState().ordersQueue.filter(order => isPendingOfferFresh(order)));
    }, Number.isFinite(expires) ? Math.max(0, expires - Date.now()) : 0);
    return () => clearTimeout(timeout);
  }, [ordersQueue, setOrdersQueue]);

  const handleDecline = useCallback(async () => {
    const selected = useOrderStore.getState().ordersQueue[0];
    if (!selected || !car?.id || !isConnected) return;
    declineOrder(selected.id);
    try {
      await declineDriverOffer({
        orderId: selected.id,
        carId: car.id,
        idempotencyKey: commandKey('decline', selected.id, car.id),
      });
      await clearPendingOrderPush(selected.id);
      void refreshOffers();
    } catch (error) {
      logOrderDiagnostic('driver_offer_decline_failed', {
        orderId: selected.id,
        message: error instanceof Error ? error.message : 'unknown',
      });
      void refreshOffers();
    }
  }, [car?.id, declineOrder, isConnected, refreshOffers]);

  useEffect(() => {
    generationRef.current += 1;
    if (!enabled || !isConnected || activeOrder || !hasLocation || !vehicleTier || !car?.id) {
      setHasDiscoveryError(false);
      setOrdersQueue([]);
      return;
    }
    void refreshOffers();
    const interval = setInterval(() => void refreshOffers(), OFFER_POLL_MS);
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') {
        setOrdersQueue(useOrderStore.getState().ordersQueue.filter(order => isPendingOfferFresh(order)));
        void refreshOffers();
      }
    });
    return () => {
      generationRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
      clearInterval(interval);
      appState.remove();
    };
  }, [activeOrder, car?.id, hasLocation, enabled, isConnected, refreshOffers, setOrdersQueue, vehicleTier]);

  useEffect(() => {
    if (!enabled || !isConnected) return;
    let cancelled = false;
    const processPush = async (event: { orderId: string }) => {
      if (cancelled) return;
      generationRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
      useOrderStore.getState().removeOrderFromQueue(event.orderId);
      await clearPendingOrderPush(event.orderId);
      if (cancelled) return;
      await refreshOffers();
    };
    const unsubscribe = registerOrderPushListener(processPush);
    void consumePendingOrderPush().then(event => event && processPush(event)).catch(() => undefined);
    return () => { cancelled = true; unsubscribe(); };
  }, [enabled, isConnected, refreshOffers]);

  return { ordersQueue, refreshOffers, handleDecline, hasDiscoveryError };
};
