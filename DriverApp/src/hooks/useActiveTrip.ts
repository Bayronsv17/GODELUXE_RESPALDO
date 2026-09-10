import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { Car, Order } from '../types';
import { getActiveDriverTrip } from '../services/driverApiService';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import { useOrderStore } from '../store/useOrderStore';
import { exitDrivingMode } from '../services/dndService';
import { logOrderDiagnostic } from '../utils/secureDiagnostics';
import { areSnapshotsCanonicallyEqual } from './useTripRecovery';

const ACTIVE_TRIP_POLL_MS = 5_000;

const toDriverStatus = (status: Order['status']) => {
  if (status === 'IN_PROGRESS') return 'STARTED' as const;
  if (status === 'ARRIVED') return 'ARRIVED' as const;
  return 'PICKING_UP_CLIENT' as const;
};

export const useActiveTrip = ({
  car,
  setCar,
  clearTravelInfo,
}: {
  car: Car | null;
  setCar: (car: Car | null) => void;
  clearTravelInfo: () => void;
}) => {
  const activeOrder = useOrderStore(state => state.activeOrder);
  const isConnected = useOfflineQueueStore(state => state.isConnected);
  const activeOrderId = activeOrder?.id ?? null;
  const activeOrderUpdatedAt = activeOrder?.updatedAt ?? null;
  const activeOrderStatus = activeOrder?.status ?? null;
  const carId = car?.id ?? null;
  const latestCarRef = useRef(car);
  const latestIsConnectedRef = useRef(isConnected);
  const activeControllerRef = useRef<AbortController | null>(null);
  const requestVersionRef = useRef(0);
  latestCarRef.current = car;
  latestIsConnectedRef.current = isConnected;

  const refreshActiveTrip = useCallback(async () => {
    if (!activeOrderId || !carId || !isConnected) return;
    if (activeControllerRef.current && !activeControllerRef.current.signal.aborted) return;

    const controller = new AbortController();
    activeControllerRef.current = controller;
    const requestVersion = ++requestVersionRef.current;
    try {
      const snapshot = await getActiveDriverTrip(carId, controller.signal);
      const store = useOrderStore.getState();
      const currentOrder = store.activeOrder;
      if (
        controller.signal.aborted ||
        requestVersion !== requestVersionRef.current ||
        !latestIsConnectedRef.current ||
        latestCarRef.current?.id !== carId ||
        currentOrder?.id !== activeOrderId ||
        (currentOrder.updatedAt ?? null) !== activeOrderUpdatedAt ||
        (currentOrder.status ?? null) !== activeOrderStatus
      ) {
        return;
      }

      if (!snapshot.order) {
        if (store.activeOrder !== null) store.setActiveOrder(null);
        if (store.ordersQueue.length > 0) store.setOrdersQueue([]);
        if (snapshot.car && !areSnapshotsCanonicallyEqual(latestCarRef.current, snapshot.car)) {
          latestCarRef.current = snapshot.car;
          setCar(snapshot.car);
        }
        const nextStatus = snapshot.car?.isActive ? 'ONLINE' : 'OFFLINE';
        if (store.driverStatus !== nextStatus) store.setDriverStatus(nextStatus);
        clearTravelInfo();
        await exitDrivingMode();
        return;
      }

      if (!snapshot.car || snapshot.order.carId !== snapshot.car.id || snapshot.car.orderID !== snapshot.order.id) {
        logOrderDiagnostic('active_trip_snapshot_rejected', {
          orderId: snapshot.order.id,
          carId: snapshot.car?.id ?? null,
        });
        return;
      }

      if (!areSnapshotsCanonicallyEqual(latestCarRef.current, snapshot.car)) {
        latestCarRef.current = snapshot.car;
        setCar(snapshot.car);
      }
      if (!areSnapshotsCanonicallyEqual(store.activeOrder, snapshot.order)) {
        store.setActiveOrder(snapshot.order);
      }
      const nextStatus = toDriverStatus(snapshot.order.status);
      if (store.driverStatus !== nextStatus) store.setDriverStatus(nextStatus);
    } catch (error) {
      if (controller.signal.aborted || requestVersion !== requestVersionRef.current) return;
      logOrderDiagnostic('active_trip_poll_failed', {
        orderId: activeOrderId,
        message: error instanceof Error ? error.message : 'unknown',
      });
    } finally {
      if (activeControllerRef.current === controller) activeControllerRef.current = null;
    }
  }, [
    activeOrderId,
    activeOrderStatus,
    activeOrderUpdatedAt,
    carId,
    clearTravelInfo,
    isConnected,
    setCar,
  ]);

  useEffect(() => {
    if (!activeOrderId || !carId || !isConnected) {
      requestVersionRef.current += 1;
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      return;
    }

    refreshActiveTrip().catch(() => undefined);
    const interval = setInterval(() => {
      refreshActiveTrip().catch(() => undefined);
    }, ACTIVE_TRIP_POLL_MS);
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') refreshActiveTrip().catch(() => undefined);
    });
    return () => {
      requestVersionRef.current += 1;
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      clearInterval(interval);
      appState.remove();
    };
  }, [activeOrderId, activeOrderUpdatedAt, carId, isConnected, refreshActiveTrip]);

  return { activeOrder, refreshActiveTrip };
};
