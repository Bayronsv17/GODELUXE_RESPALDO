import { AppAlert as Alert } from '../store/useAppDialogStore';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Car, DriverTripTransition, Order, VehicleTier } from '../types';
import {
  claimDriverTrip,
  setDriverAvailability,
  submitDriverPassengerFeedback,
  transitionDriverTrip,
} from '../services/driverApiService';
import { enterDrivingMode, exitDrivingMode } from '../services/dndService';
import { useChatStore } from '../store/useChatStore';
import { useDriverStore } from '../store/useDriverStore';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import { useOrderStore } from '../store/useOrderStore';
import { logOrderDiagnostic } from '../utils/secureDiagnostics';
import { isPendingOfferFresh } from '../utils/orderDiscovery';

interface DriverPosition {
  latitude: number;
  longitude: number;
  heading?: number | null;
}

const idempotencyKey = (kind: string, entityId: string) => `${kind}:${entityId}:${Date.now()}`;

const allowedTransitions: Record<NonNullable<Order['status']>, readonly DriverTripTransition[]> = {
  PENDING: [],
  ACCEPTED: ['ARRIVED', 'CANCELLED'],
  ARRIVED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const useTripActions = ({
  car,
  setCar,
  driverLocation,
  refreshDriverLocation,
  vehicleTier: _vehicleTier,
  clearTravelInfo,
  refreshOffers,
}: {
  car: Car | null;
  setCar: (car: Car | null) => void;
  driverLocation?: DriverPosition | null;
  refreshDriverLocation?: () => Promise<DriverPosition | null>;
  vehicleTier?: VehicleTier;
  clearTravelInfo: () => void;
  refreshOffers: () => Promise<void>;
}) => {
  const { t } = useTranslation();
  const isConnected = useOfflineQueueStore(state => state.isConnected);
  const inFlightRef = useRef(false);
  const [paymentSetupRequired, setPaymentSetupRequired] = useState(false);
  const dismissPaymentSetup = useCallback(() => setPaymentSetupRequired(false), []);
  const driverStatus = useOrderStore(state => state.driverStatus);
  const isTogglingAvailability = useOrderStore(state => state.isTogglingAvailability);

  const requireOnlineCommand = useCallback(() => {
    if (!isConnected) {
      Alert.alert(
        t('orderAlerts.connectionErrorTitle', 'Sin conexión'),
        t('orderAlerts.connectionRequired', 'Conéctate a internet para realizar esta acción.'),
      );
      return false;
    }
    return true;
  }, [isConnected, t]);

  const toggleAvailability = useCallback(async () => {
    const store = useOrderStore.getState();
    if (store.isTogglingAvailability || store.activeOrder || !car?.id || !requireOnlineCommand()) return;
    const nextAvailable = store.driverStatus === 'OFFLINE';
    if (nextAvailable && store.financiallyBlocked === true) {
      Alert.alert(
        t('orderAlerts.accountRestrictedTitle', 'Cuenta restringida'),
        t('orderAlerts.accountRestrictedMessage', 'Regulariza tu balance antes de volver a recibir viajes.'),
      );
      return;
    }

    store.setIsTogglingAvailability(true);
    try {
      let availabilityLocation = driverLocation;
      if (nextAvailable && !availabilityLocation && refreshDriverLocation) {
        availabilityLocation = await refreshDriverLocation();
      }
      if (nextAvailable && !availabilityLocation) {
        Alert.alert(
          t('orderAlerts.locationRequiredTitle', 'Ubicación requerida'),
          t(
            'orderAlerts.locationRequiredMessage',
            'No pudimos obtener una ubicación GPS reciente. Activa la ubicación precisa y vuelve a intentarlo.',
          ),
        );
        return;
      }

      const latestStore = useOrderStore.getState();
      if (
        nextAvailable
        && (
          latestStore.driverStatus !== 'OFFLINE'
          || Boolean(latestStore.activeOrder)
          || latestStore.financiallyBlocked === true
          || useDriverStore.getState().car?.id !== car.id
        )
      ) return;

      const result = await setDriverAvailability({
        carId: car.id,
        isAvailable: nextAvailable,
        position: availabilityLocation ?? undefined,
        idempotencyKey: idempotencyKey('availability', car.id),
      });
      setCar(result.car);
      store.setOrdersQueue([]);
      store.setDriverStatus(nextAvailable ? 'ONLINE' : 'OFFLINE');
      if (nextAvailable) void refreshOffers();
    } catch (error) {
      const failure = error as { code?: string; status?: number; requestId?: string } | null;
      logOrderDiagnostic('driver_availability_failed', {
        code: failure?.code ?? 'UNKNOWN',
        status: failure?.status ?? 0,
        requestId: failure?.requestId ?? null,
      });
      if ((error as { code?: string })?.code === 'DRIVER_FINANCIAL_SETUP_REQUIRED') {
        setPaymentSetupRequired(true);
        return;
      }
      if (failure?.code === 'ACTIVE_TRIP_EXISTS') {
        Alert.alert(
          t('orderAlerts.assignmentPendingTitle', 'Asignaci\u00f3n pendiente'),
          t('orderAlerts.assignmentPendingMessage', 'El servidor detecta un viaje asignado pendiente de resolver. No puedes iniciar otro turno hasta revisar esa asignaci\u00f3n.'),
        );
        return;
      }
      Alert.alert(
        t('orderAlerts.availabilityErrorTitle', 'No se pudo cambiar tu disponibilidad'),
        t('orderAlerts.availabilityErrorMessage', 'We could not update your availability. Check your connection and try again.'),
      );
    } finally {
      useOrderStore.getState().setIsTogglingAvailability(false);
    }
  }, [car?.id, driverLocation, refreshDriverLocation, refreshOffers, requireOnlineCommand, setCar, t]);

  const handleAccept = useCallback(async () => {
    const store = useOrderStore.getState();
    const selected = store.ordersQueue[0];
    if (inFlightRef.current || store.activeOrder || !selected || !car?.id || !requireOnlineCommand()) return;
    if (!isPendingOfferFresh(selected)) {
      store.removeOrderFromQueue(selected.id);
      void refreshOffers();
      return;
    }
    inFlightRef.current = true;
    try {
      const result = await claimDriverTrip({
        orderId: selected.id,
        carId: car.id,
        idempotencyKey: `claim:${selected.id}:${car.id}`,
      });
      setCar(result.car);
      store.setOrdersQueue([]);
      store.setActiveOrder(result.order);
      store.setDriverStatus('PICKING_UP_CLIENT');
      await enterDrivingMode();
    } catch (error) {
      // Remove the stale snapshot, then let authoritative discovery decide
      // whether it can return. A failed claim is not a voluntary decline.
      store.removeOrderFromQueue(selected.id);
      void refreshOffers();
      if ((error as { code?: string })?.code === 'DRIVER_FINANCIAL_SETUP_REQUIRED') {
        setPaymentSetupRequired(true);
        return;
      }
      Alert.alert(
        t('orderAlerts.unavailableTitle', 'Viaje no disponible'),
        error instanceof Error ? error.message : t('orderAlerts.unavailableMessage', 'Otro conductor tomo este viaje.'),
      );
    } finally {
      inFlightRef.current = false;
    }
  }, [car, refreshOffers, requireOnlineCommand, setCar, t]);

  const transition = useCallback(async (toStatus: DriverTripTransition, reason?: string) => {
    const store = useOrderStore.getState();
    const active = store.activeOrder;
    if (inFlightRef.current || !active?.status || !car?.id || !requireOnlineCommand()) return null;
    if (!allowedTransitions[active.status]?.includes(toStatus)) {
      throw new Error(`INVALID_LOCAL_TRANSITION:${active.status}->${toStatus}`);
    }

    inFlightRef.current = true;
    try {
      const result = await transitionDriverTrip({
        orderId: active.id,
        carId: car.id,
        toStatus,
        reason,
        idempotencyKey: `transition:${toStatus}:${active.id}:${car.id}`,
      });
      const nextOrder = result.order;
      setCar(result.car);

      if (toStatus === 'ARRIVED') {
        store.setActiveOrder(nextOrder);
        store.setDriverStatus('ARRIVED');
      } else if (toStatus === 'IN_PROGRESS') {
        store.setActiveOrder(nextOrder);
        store.setDriverStatus('STARTED');
      } else {
        store.setActiveOrder(null);
        store.setOrdersQueue([]);
        store.setDriverStatus('OFFLINE');
        clearTravelInfo();
        useChatStore.getState().clearChat(active.id);
        await exitDrivingMode();
        if (toStatus === 'COMPLETED') {
          store.setCompletedOrder(nextOrder);
          store.setCompletedOrderId(active.id);
        }
      }
      return nextOrder;
    } catch (error) {
      logOrderDiagnostic('driver_trip_transition_failed', {
        orderId: active.id,
        toStatus,
        message: error instanceof Error ? error.message : 'unknown',
      });
      Alert.alert(
        t('orderAlerts.transitionErrorTitle', 'No se pudo actualizar el viaje'),
        error instanceof Error ? error.message : t('orderAlerts.unknown', 'Error desconocido'),
      );
      return null;
    } finally {
      inFlightRef.current = false;
    }
  }, [car, clearTravelInfo, requireOnlineCommand, setCar, t]);

  const markOrderArrived = useCallback(() => transition('ARRIVED'), [transition]);
  const markOrderStarted = useCallback(() => transition('IN_PROGRESS'), [transition]);
  const markOrderCompleted = useCallback(() => transition('COMPLETED'), [transition]);
  const handleCancelTrip = useCallback((reason: string) => transition('CANCELLED', reason), [transition]);

  const finishCompletedFlow = useCallback(() => {
    const store = useOrderStore.getState();
    store.setCompletedOrder(null);
    store.setCompletedOrderId(null);
  }, []);

  const submitPassengerRating = useCallback(async (orderId: string, rating: number, comment?: string | null) => {
    await submitDriverPassengerFeedback({
      orderId,
      rating,
      comment,
      idempotencyKey: `passenger-feedback:${orderId}:${rating}`,
    });
  }, []);

  return {
    paymentSetupRequired,
    dismissPaymentSetup,
    driverStatus,
    isTogglingAvailability,
    toggleAvailability,
    handleAccept,
    markOrderArrived,
    markOrderStarted,
    markOrderCompleted,
    handleCancelTrip,
    finishCompletedFlow,
    submitPassengerRating,
  };
};
