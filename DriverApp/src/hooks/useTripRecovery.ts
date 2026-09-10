import { useCallback, useEffect, useRef } from 'react';
import type { Car, Order } from '../types';
import { getActiveDriverTrip } from '../services/driverApiService';
import { useOrderStore } from '../store/useOrderStore';
import { enterDrivingMode, exitDrivingMode } from '../services/dndService';
import { logOrderDiagnostic } from '../utils/secureDiagnostics';

const toDriverStatus = (status: Order['status']) => {
  if (status === 'IN_PROGRESS') return 'STARTED' as const;
  if (status === 'ARRIVED') return 'ARRIVED' as const;
  return 'PICKING_UP_CLIENT' as const;
};

/**
 * REST snapshots are JSON-shaped records, so key order and omitted optional
 * values must not make an otherwise identical snapshot look new.
 */
export const areSnapshotsCanonicallyEqual = (left: unknown, right: unknown): boolean => {
  if (left == null || right == null) return left == null && right == null;
  if (Object.is(left, right)) return true;
  if (typeof left !== typeof right) return false;

  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => areSnapshotsCanonicallyEqual(value, right[index]));
  }

  if (typeof left !== 'object' || typeof right !== 'object') return false;

  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).filter(key => leftRecord[key] != null).sort();
  const rightKeys = Object.keys(rightRecord).filter(key => rightRecord[key] != null).sort();

  return leftKeys.length === rightKeys.length &&
    leftKeys.every((key, index) =>
      key === rightKeys[index] &&
      areSnapshotsCanonicallyEqual(leftRecord[key], rightRecord[key]),
    );
};

const getOrderRequestIdentity = (order: Order | null) => ({
  id: order?.id ?? null,
  status: order?.status ?? null,
  updatedAt: order?.updatedAt ?? null,
});

export const useTripRecovery = ({
  setCar,
  clearTravelInfo,
}: {
  setCar: (car: Car | null) => void;
  clearTravelInfo: () => void;
}) => {
  const activeControllerRef = useRef<AbortController | null>(null);
  const requestVersionRef = useRef(0);

  useEffect(() => () => {
    requestVersionRef.current += 1;
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
  }, []);

  const bootstrapOpenOrders = useCallback(async (
    resolvedCar: Car,
    signal?: AbortSignal,
    getCurrentCar?: () => Car | null,
  ) => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    const relayAbort = () => controller.abort();
    signal?.addEventListener('abort', relayAbort);
    if (signal?.aborted) controller.abort();
    activeControllerRef.current = controller;
    const requestVersion = ++requestVersionRef.current;
    const initialOrderIdentity = getOrderRequestIdentity(useOrderStore.getState().activeOrder);

    try {
      const snapshot = await getActiveDriverTrip(resolvedCar.id, controller.signal);
      const currentOrderIdentity = getOrderRequestIdentity(useOrderStore.getState().activeOrder);
      const currentCar = getCurrentCar ? getCurrentCar() : resolvedCar;
      if (
        controller.signal.aborted ||
        requestVersion !== requestVersionRef.current ||
        !currentCar ||
        currentCar.id !== resolvedCar.id ||
        !areSnapshotsCanonicallyEqual(initialOrderIdentity, currentOrderIdentity)
      ) {
        return;
      }

      const store = useOrderStore.getState();
      const nextCar = snapshot.car ?? resolvedCar;

      if (!snapshot.order) {
        if (store.ordersQueue.length > 0) store.setOrdersQueue([]);
        if (!areSnapshotsCanonicallyEqual(currentCar, nextCar)) setCar(nextCar);
        if (store.activeOrder !== null) store.setActiveOrder(null);
        const nextStatus = nextCar.isActive ? 'ONLINE' : 'OFFLINE';
        if (store.driverStatus !== nextStatus) store.setDriverStatus(nextStatus);
        clearTravelInfo();
        await exitDrivingMode();
        return;
      }

      if (!snapshot.car || snapshot.order.carId !== snapshot.car.id || snapshot.car.orderID !== snapshot.order.id) {
        store.setActiveOrder(null);
        store.setDriverStatus('OFFLINE');
        throw new Error('ACTIVE_TRIP_ASSIGNMENT_MISMATCH');
      }

      if (store.ordersQueue.length > 0) store.setOrdersQueue([]);
      if (!areSnapshotsCanonicallyEqual(currentCar, snapshot.car)) setCar(snapshot.car);
      if (!areSnapshotsCanonicallyEqual(store.activeOrder, snapshot.order)) {
        store.setActiveOrder(snapshot.order);
      }
      const nextStatus = toDriverStatus(snapshot.order.status);
      if (store.driverStatus !== nextStatus) store.setDriverStatus(nextStatus);
      await enterDrivingMode();
      logOrderDiagnostic('active_trip_restored', {
        orderId: snapshot.order.id,
        carId: snapshot.car.id,
        status: snapshot.order.status,
      });
    } catch (error) {
      if (controller.signal.aborted || requestVersion !== requestVersionRef.current) return;
      logOrderDiagnostic('active_trip_restore_failed', {
        carId: resolvedCar.id,
        message: error instanceof Error ? error.message : 'unknown',
      });
      throw error;
    } finally {
      signal?.removeEventListener('abort', relayAbort);
      if (activeControllerRef.current === controller) activeControllerRef.current = null;
    }
  }, [clearTravelInfo, setCar]);

  return { bootstrapOpenOrders };
};
