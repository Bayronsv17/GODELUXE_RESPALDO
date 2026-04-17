import { useEffect, useCallback, useState } from 'react';
import { Alert } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {
  updateDriverCar,
  updateOrderData,
  fetchNewOrders as apiFetchNewOrders,
  fetchUnfulfilledOrders as apiFetchUnfulfilledOrders,
  getOrder,
} from '../services/restOrderService';
import { registerTripInRDS } from '../services/restOrderService';
import { client } from '../services/amplifyConfig';
import { calculateFare } from '../utils/fareUtils';
import { haversineDistanceKm } from '../utils/locationUtils';
import { Car, Order } from '../types';
import { useOrderStore } from '../store/useOrderStore';
import { isSimulatedOrder, maybeInjectSimulatedOrder } from './orderSimulationUtils';
import { enterDrivingMode, exitDrivingMode } from '../services/dndService';

/** Radio máximo en km — el conductor solo ve órdenes dentro de este radio.
 *  20 km cubre cualquier ciudad de México sin captar viajes de otra ciudad.
 *  Configurable: aumentar para zonas rurales, reducir en ciudades densas.
 */
const GEOFENCE_RADIUS_KM = 20;

interface DriverPosition {
    latitude: number;
    longitude: number;
}

interface UseOrderManagementProps {
    car: Car | null;
    setCar: React.Dispatch<React.SetStateAction<Car | null>>;
    earningsMultiplier: number;
    travelInfoDistance?: number;
    clearTravelInfo: () => void;
    /** Ubicación actual del conductor — usada para el filtro geográfico */
    driverLocation?: DriverPosition | null;
}

export function useOrderManagement({ car, setCar, earningsMultiplier, travelInfoDistance, clearTravelInfo, driverLocation }: UseOrderManagementProps) {
    const {
        driverStatus,
        setDriverStatus,
        ordersQueue,
        setOrdersQueue,
        addOrderToQueue,
        activeOrder,
        setActiveOrder,
        completedOrder,
        setCompletedOrder,
        totalEarnings,
        setTotalEarnings,
        isTogglingAvailability,
        setIsTogglingAvailability,
        setRestTripId,
    } = useOrderStore();

    const isOnline = driverStatus !== 'OFFLINE';

    // ── Estado de red para forzar reconexiones ─────────────────────────────────
    const [isNetworkConnected, setIsNetworkConnected] = useState<boolean>(true);

    useEffect(() => {
        const unsubscribe = NetInfo.addEventListener(state => {
            const connected = !!state.isConnected && !!state.isInternetReachable;
            setIsNetworkConnected(connected);
            if (connected && isOnline) {
                console.log('[useOrderManagement] Red recuperada — reconectando y fetcheando nuevas órdenes...');
                void fetchNewOrders();
            }
        });
        return () => unsubscribe();
    }, [isOnline]); // eslint-disable-next-line react-hooks/exhaustive-deps

    /**
     * Filtra una orden por radio geográfico respecto a la ubicación del conductor.
     * Usa originLat/originLng de la orden para calcular la distancia.
     * Si no hay ubicación del conductor disponible → deja pasar todas las órdenes
     * (fallback seguro para evitar que el conductor no vea nada).
     */
    const isWithinRadius = useCallback((order: Order): boolean => {
        if (!driverLocation) return true; // Sin GPS todavía → no filtrar
        const originLat = order.originLat;
        const originLng = order.originLng;
        if (originLat == null || originLng == null) return true;
        const distKm = haversineDistanceKm(
            driverLocation.latitude,
            driverLocation.longitude,
            originLat,
            originLng,
        );
        return distKm <= GEOFENCE_RADIUS_KM;
    }, [driverLocation]);

    const fetchNewOrders = useCallback(async () => {
        try {
            const items = await apiFetchNewOrders();
            // Filtrar por radio geográfico del conductor
            const nearby = items.filter(isWithinRadius);
            const finalQueue = maybeInjectSimulatedOrder(nearby, Boolean(driverLocation));
            setOrdersQueue(finalQueue);
        } catch (error) {
            console.warn('Error fetching new orders', error);
        }
    }, [setOrdersQueue, isWithinRadius, driverLocation]);

    const bootstrapOpenOrders = useCallback(async (resolvedCar: Car) => {
        try {
            const openOrders = await apiFetchUnfulfilledOrders(resolvedCar.id);

            const assignedActiveOrder = openOrders.find(
                (order) =>
                    order.carId === resolvedCar.id &&
                    (order.status === 'ACCEPTED'),
            );

            if (assignedActiveOrder) {
                setActiveOrder(assignedActiveOrder);
                setDriverStatus('ACCEPTED');
            } else if (resolvedCar.orderID) {
                const order = await getOrder(resolvedCar.orderID);
                if (order && order.status !== 'COMPLETED' && order.status !== 'CANCELLED') {
                    setActiveOrder(order);
                    setDriverStatus('ACCEPTED');
                }
            }

            const pendingQueue = openOrders.filter((order) => order.status === 'PENDING' && !order.carId);
            setOrdersQueue(pendingQueue);
        } catch (error) {
            console.warn('Error bootstrapping open orders', error);
        }
    }, [setActiveOrder, setDriverStatus, setOrdersQueue]);

    const toggleAvailability = async () => {
        if (!car || isTogglingAvailability) return;

        const nextActive = !isOnline;
        const previousCar = car;
        const previousStatus = driverStatus;

        setIsTogglingAvailability(true);
        setDriverStatus(nextActive ? 'ONLINE' : 'OFFLINE');
        setCar((prev) => (prev ? { ...prev, isAvailable: nextActive } : prev));

        if (!nextActive) {
            setOrdersQueue([]);
        }

        try {
            const updatedCar = await updateDriverCar({ id: car.id, isAvailable: nextActive });
            if (updatedCar) setCar(updatedCar);

            if (nextActive) {
                await fetchNewOrders();
            } else {
                setActiveOrder(null);
            }
        } catch (error) {
            console.warn('Error toggling availability', error);
            setCar(previousCar);
            setDriverStatus(previousStatus);
        } finally {
            setIsTogglingAvailability(false);
        }
    };

    const handleAccept = async () => {
        // ── Guard: conductor ya tiene viaje activo ─────────────────────────────
        if (activeOrder) {
            console.warn('[handleAccept] Bloqueado: conductor ya tiene un viaje activo.');
            return;
        }
        if (!car || ordersQueue.length === 0) return;
        const selectedOrder = ordersQueue[0];
        try {
            if (isSimulatedOrder(selectedOrder.id)) {
                const acceptedOrder = { ...selectedOrder, status: 'ACCEPTED', carId: car.id };
                setActiveOrder(acceptedOrder as any);
                clearTravelInfo();
                setOrdersQueue([]);  // limpiar toda la cola: conductor ocupado
                void enterDrivingMode(); // 🔕 activar modo conducción
                setDriverStatus('PICKING_UP_CLIENT');
                return;
            }

            // Concurrency Check — verifica estado actual antes de escribir
            const currentOrder = await getOrder(selectedOrder.id);
            if (!currentOrder || currentOrder.status !== 'PENDING' || currentOrder.carId) {
                setOrdersQueue(ordersQueue.filter((order) => order.id !== selectedOrder.id));
                Alert.alert('Viaje no disponible', 'Lo sentimos, este viaje ya fue aceptado por otro conductor o fue cancelado.');
                return;
            }

            const accepted = await updateOrderData({ id: selectedOrder.id, status: 'ACCEPTED', carId: car.id });
            await updateDriverCar({ id: car.id, orderID: selectedOrder.id });

            const acceptedOrder = accepted ?? { ...selectedOrder, status: 'ACCEPTED', carId: car.id };
            setActiveOrder(acceptedOrder);

            // ── Registrar viaje en RDS (nueva infra) y guardar UUID ──────────────
            registerTripInRDS(acceptedOrder as Order).then((trip) => {
                if (trip?.tripId) setRestTripId(trip.tripId);
            }).catch(() => {/* fallo silencioso — Amplify capta el estado */});

            clearTravelInfo();
            setOrdersQueue([]);  // limpiar toda la cola: conductor ya no disponible
            void enterDrivingMode(); // 🔕 activar modo conducción
            setDriverStatus('PICKING_UP_CLIENT');
        } catch (error) {
            console.warn('Error accepting order', error);
        }
    };

    const handleDecline = () => {
        setOrdersQueue(ordersQueue.slice(1));
    };

    const markOrderStarted = async () => {
        if (!activeOrder) return;
        try {
            // El backend actual no tiene 'STARTED', seguimos en 'ACCEPTED'
            // pero podríamos manejar un sub-estado local si fuera necesario.
            setDriverStatus('STARTED'); 
        } catch (error) {
            console.warn('Error marking started', error);
        }
    };

    const markOrderCompleted = async () => {
        if (!activeOrder || !car) return;
        try {
            const completedFare =
                typeof activeOrder.fareTotal === 'number'
                    ? activeOrder.fareTotal
                    : typeof travelInfoDistance === 'number'
                        ? calculateFare(travelInfoDistance, earningsMultiplier)
                        : 0;

            if (isSimulatedOrder(activeOrder.id)) {
                const finishedOrder = { ...activeOrder, status: 'COMPLETED' };
                setTotalEarnings((prev) => prev + completedFare);
                setCompletedOrder({ ...finishedOrder, fareTotal: completedFare } as any);
                setActiveOrder(null);
                void exitDrivingMode(); // 🔔 restaurar notificaciones
                setDriverStatus('OFFLINE'); 
                clearTravelInfo();
                return;
            }

            const finishedOrder = await updateOrderData({ id: activeOrder.id, status: 'COMPLETED' });
            await updateDriverCar({ id: car.id, orderID: null });
            
            setTotalEarnings((prev) => prev + completedFare);

            setCompletedOrder({ ...finishedOrder, fareTotal: completedFare });
            setActiveOrder(null);
            setRestTripId(null); // limpiar UUID de RDS al completar
            void exitDrivingMode(); // 🔔 restaurar notificaciones
            setDriverStatus('OFFLINE');
            clearTravelInfo();
        } catch (error) {
            console.warn('Error completing order', error);
        }
    };

    const finishCompletedFlow = () => {
        setCompletedOrder(null);
        setDriverStatus('ONLINE');
        void fetchNewOrders();
    };

    const handleCancelTrip = async (reason: string) => {
        if (!activeOrder || !car) return;
        try {
            if (isSimulatedOrder(activeOrder.id)) {
                setActiveOrder(null);
                void exitDrivingMode(); // 🔔 restaurar notificaciones
                setDriverStatus('ONLINE');
                clearTravelInfo();
                void fetchNewOrders();
                return;
            }

            await updateOrderData({ id: activeOrder.id, status: 'CANCELLED' });
            await updateDriverCar({ id: car.id, orderID: null });
            
            setActiveOrder(null);
            setRestTripId(null); // limpiar UUID de RDS al cancelar
            void exitDrivingMode(); // 🔔 restaurar notificaciones
            setDriverStatus('ONLINE');
            clearTravelInfo();
            void fetchNewOrders();
        } catch (error) {
            console.warn('Error cancelling trip', error);
        }
    };

    useEffect(() => {
        // ── Pausar suscripción cuando el conductor está en ruta ─────────────────
        // Si ya hay un activeOrder, no tiene sentido escuchar nuevas órdenes.
        // React se encargará de desuscribir al cambiar activeOrder o perder red.
        if (!isOnline || !car || !!activeOrder || !isNetworkConnected) return;

        console.log('[useOrderManagement] Suscribiendo a nuevas órdenes...');
        const sub = client.models.Order.onCreate().subscribe({
            next: (data: any) => {
                const order: Order | undefined = data;
                if (order && order.status === 'PENDING' && isWithinRadius(order)) {
                    addOrderToQueue(order);
                }
            },
            error: (err: any) => console.warn('Order subscription error', err),
        });

        return () => sub.unsubscribe();
    }, [isOnline, car, activeOrder, addOrderToQueue, isWithinRadius, isNetworkConnected]);

    useEffect(() => {
        if (!activeOrder?.id || !isNetworkConnected) return;

        console.log('[useOrderManagement] Suscribiendo a actualizaciones del viaje activo:', activeOrder.id);
        const sub = client.models.Order.onUpdate({ filter: { id: { eq: activeOrder.id } } }).subscribe({
            next: (data: any) => {
                const updated: Order | undefined = data;
                if (updated) {
                    setActiveOrder(updated);
                }
            },
            error: (err: any) => console.warn('Order update sub error', err),
        });

        return () => sub.unsubscribe();
    }, [activeOrder?.id, setActiveOrder, isNetworkConnected]);

    useEffect(() => {
        if (!car?.id || !isNetworkConnected) return;

        const sub = client.models.Car.onUpdate({ filter: { id: { eq: car.id } } }).subscribe({
            next: (data: any) => {
                const updated: Car | undefined = data;
                if (!updated) return;
                setCar(updated);
                if (!activeOrder) {
                    setDriverStatus(updated.isAvailable ? 'ONLINE' : 'OFFLINE');
                }
            },
            error: (err: any) => console.warn('Car update sub error', err),
        });

        return () => sub.unsubscribe();
    }, [car?.id, activeOrder, setCar, setDriverStatus, isNetworkConnected]);

    useEffect(() => {
        if (!isOnline) return;
        fetchNewOrders();
    }, [isOnline, fetchNewOrders]);

    return {
        driverStatus,
        setDriverStatus,
        ordersQueue,
        isOnline,
        activeOrder,
        completedOrder,
        totalEarnings,
        isTogglingAvailability,
        bootstrapOpenOrders,
        toggleAvailability,
        handleAccept,
        handleDecline,
        markOrderStarted,
        markOrderCompleted,
        finishCompletedFlow,
        handleCancelTrip,
    };
}

