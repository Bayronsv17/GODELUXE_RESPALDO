import { useEffect, useCallback, useState, useRef } from 'react';
import { Alert } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {
  updateDriverCar,
  updateOrderData,
  fetchNewOrders as apiFetchNewOrders,
  fetchUnfulfilledOrders as apiFetchUnfulfilledOrders,
  getOrder,
  updateDriverLocation,
  subscribeToNewOrders,
  subscribeToOrderUpdates,
  subscribeToCarUpdates,
} from '../services/amplifyDataService';
import { calculateFare } from '../utils/fareUtils';
import { haversineDistanceKm } from '../utils/locationUtils';
import { Car, Order } from '../types';
import { useOrderStore } from '../store/useOrderStore';
import { isSimulatedOrder, maybeInjectSimulatedOrder } from './orderSimulationUtils';
import { enterDrivingMode, exitDrivingMode } from '../services/dndService';
import { APP_CONFIG } from '../config/appConfig';

/** Radio máximo en km — el conductor solo ve órdenes dentro de este radio. */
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
    /** Ubicación actual del conductor — usada para el filtro geográfico y GPS */
    driverLocation?: DriverPosition | null;
    /** UUID de Cognito (driverId) — mantenido por compatibilidad */
    driverId?: string;
}

export function useOrderManagement({ car, setCar, earningsMultiplier, travelInfoDistance, clearTravelInfo, driverLocation, driverId }: UseOrderManagementProps) {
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
        declineOrder,
        declinedOrderTimestamps,
    } = useOrderStore();

    const isOnline = driverStatus !== 'OFFLINE';

    // ── Timer GPS (30 segundos) — actualiza posición vía AppSync ──────────────
    const gpsIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const driverLocationRef = useRef(driverLocation);
    driverLocationRef.current = driverLocation;

    const startGpsTimer = useCallback(() => {
        if (gpsIntervalRef.current) return;
        gpsIntervalRef.current = setInterval(() => {
            if (!car?.id || !driverLocationRef.current) return;
            void updateDriverLocation(
                car.id,
                driverLocationRef.current.latitude,
                driverLocationRef.current.longitude,
            );
        }, APP_CONFIG.REST_API.LOCATION_REPORT_INTERVAL_MS);
        console.log('[useOrderManagement] Timer GPS iniciado (AppSync)');
    }, [car?.id]);

    const stopGpsTimer = useCallback(() => {
        if (gpsIntervalRef.current) {
            clearInterval(gpsIntervalRef.current);
            gpsIntervalRef.current = null;
            console.log('[useOrderManagement] Timer GPS detenido');
        }
    }, []);

    useEffect(() => {
        return () => stopGpsTimer();
    }, [stopGpsTimer]);

    // ── Estado de red ──────────────────────────────────────────────────────────
    const [isNetworkConnected, setIsNetworkConnected] = useState<boolean>(true);

    useEffect(() => {
        const unsubscribe = NetInfo.addEventListener(state => {
            const connected = !!state.isConnected && !!state.isInternetReachable;
            setIsNetworkConnected(connected);
            if (connected && isOnline) {
                console.log('[useOrderManagement] Red recuperada — refetcheando órdenes...');
                void fetchNewOrders();
            }
        });
        return () => unsubscribe();
    }, [isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

    /** Filtra una orden por radio geográfico. */
    const isWithinRadius = useCallback((order: Order): boolean => {
        if (!driverLocation) return true;
        const lat = order.originLatitude;
        const lng = order.originLongitude;
        if (lat == null || lng == null) return true;
        const distKm = haversineDistanceKm(
            driverLocation.latitude,
            driverLocation.longitude,
            lat,
            lng,
        );
        return distKm <= GEOFENCE_RADIUS_KM;
    }, [driverLocation]);

    const fetchNewOrders = useCallback(async () => {
        try {
            const items = await apiFetchNewOrders();
            const now = Date.now();
            const nearby = items.filter((o) => {
                const declinedAt = declinedOrderTimestamps[o.id];
                const isRecentlyDeclined = declinedAt && now - declinedAt < 120000;
                return isWithinRadius(o) && !isRecentlyDeclined;
            });
            const finalQueue = maybeInjectSimulatedOrder(nearby, Boolean(driverLocation));
            setOrdersQueue(finalQueue);
        } catch (error) {
            console.warn('Error fetching new orders', error);
        }
    }, [setOrdersQueue, isWithinRadius, driverLocation, declinedOrderTimestamps]);

    const bootstrapOpenOrders = useCallback(async (resolvedCar: Car) => {
        try {
            const openOrders = await apiFetchUnfulfilledOrders(resolvedCar.id);
            
            // Buscar si hay algún viaje que no esté completado ni cancelado
            const active = openOrders.find((order) => 
                order.status === 'ACCEPTED' || 
                order.status === 'ARRIVED' || 
                order.status === 'IN_PROGRESS'
            );

            if (active) {
                setActiveOrder(active);
                // Mapear el status del backend al status local del DriverApp
                if (active.status === 'IN_PROGRESS') {
                    setDriverStatus('STARTED');
                } else if (active.status === 'ARRIVED') {
                    setDriverStatus('ARRIVED');
                } else {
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
        setCar((prev) => (prev ? { ...prev, isActive: nextActive } : prev));

        if (!nextActive) setOrdersQueue([]);

        try {
            // Actualizar disponibilidad en AppSync (isActive) y asegurar vinculación de usuario
            const updatedCar = await updateDriverCar({ 
                id: car.id, 
                isActive: nextActive,
                userId: driverId // Asegura que el cliente pueda encontrar nuestro nombre
            });
            if (updatedCar) setCar(updatedCar);

            if (nextActive) {
                startGpsTimer();
                await fetchNewOrders();
            } else {
                stopGpsTimer();
                setActiveOrder(null);
            }
        } catch (error) {
            console.warn('Error toggling availability', error);
            setCar(previousCar);
            setDriverStatus(previousStatus);
            if (!nextActive) stopGpsTimer();
        } finally {
            setIsTogglingAvailability(false);
        }
    };

    const handleAccept = async () => {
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
                setOrdersQueue([]);
                void enterDrivingMode();
                setDriverStatus('PICKING_UP_CLIENT');
                return;
            }

            // Concurrency check — verificar estado actual antes de escribir
            const currentOrder = await getOrder(selectedOrder.id);
            if (!currentOrder || currentOrder.status !== 'PENDING' || currentOrder.carId) {
                setOrdersQueue(ordersQueue.filter((o) => o.id !== selectedOrder.id));
                Alert.alert('Viaje no disponible', 'Lo sentimos, este viaje ya fue aceptado por otro conductor o fue cancelado.');
                return;
            }

            // Actualizar orden y vehículo en AppSync
            const accepted = await updateOrderData({ id: selectedOrder.id, status: 'ACCEPTED', carId: car.id });
            await updateDriverCar({ id: car.id, orderID: selectedOrder.id });

            const acceptedOrder = accepted ?? { ...selectedOrder, status: 'ACCEPTED', carId: car.id };
            setActiveOrder(acceptedOrder);
            clearTravelInfo();
            setOrdersQueue([]);
            void enterDrivingMode();
            setDriverStatus('PICKING_UP_CLIENT');
        } catch (error) {
            console.warn('Error accepting order', error);
        }
    };

    const handleDecline = () => {
        if (ordersQueue.length > 0) {
            declineOrder(ordersQueue[0].id);
        }
    };

    const markOrderArrived = async () => {
        if (!activeOrder) return;
        try {
            const updated = await updateOrderData({ id: activeOrder.id, status: 'ARRIVED' });
            if (updated) setActiveOrder(updated);
            setDriverStatus('ARRIVED');
            console.log('[useOrderManagement] Orden marcada como ARRIVED');
        } catch (error) {
            console.warn('Error marking arrived', error);
        }
    };

    const markOrderStarted = async () => {
        if (!activeOrder) return;
        try {
            const updated = await updateOrderData({ id: activeOrder.id, status: 'IN_PROGRESS' });
            if (updated) setActiveOrder(updated);
            setDriverStatus('STARTED');
            console.log('[useOrderManagement] Orden marcada como IN_PROGRESS');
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
                void exitDrivingMode();
                setDriverStatus('OFFLINE');
                clearTravelInfo();
                return;
            }

            // Actualizar orden y vehículo en AppSync
            const finishedOrder = await updateOrderData({ id: activeOrder.id, status: 'COMPLETED' });
            await updateDriverCar({ id: car.id, orderID: null });

            setTotalEarnings((prev) => prev + completedFare);
            setCompletedOrder({ ...finishedOrder, fareTotal: completedFare });
            setActiveOrder(null);
            void exitDrivingMode();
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
                void exitDrivingMode();
                setDriverStatus('ONLINE');
                clearTravelInfo();
                void fetchNewOrders();
                return;
            }

            // Cancelar en AppSync
            await updateOrderData({ id: activeOrder.id, status: 'CANCELLED' });
            await updateDriverCar({ id: car.id, orderID: null });

            setActiveOrder(null);
            void exitDrivingMode();
            setDriverStatus('ONLINE');
            clearTravelInfo();
            void fetchNewOrders();
        } catch (error) {
            console.warn('Error cancelling trip', error);
        }
    };

    // ── Suscripción: nuevas órdenes ────────────────────────────────────────────
    useEffect(() => {
        if (!isOnline || !car || !!activeOrder || !isNetworkConnected) return;

        console.log('[useOrderManagement] Suscribiendo a nuevas órdenes (AppSync)...');
        const unsub = subscribeToNewOrders(
            (order) => {
                if (order.status === 'PENDING' && isWithinRadius(order)) {
                    addOrderToQueue(order);
                }
            },
            (err) => console.warn('Order subscription error', err),
        );
        return unsub;
    }, [isOnline, car, activeOrder, addOrderToQueue, isWithinRadius, isNetworkConnected]);

    // ── Suscripción: actualizaciones del viaje activo ─────────────────────────
    useEffect(() => {
        if (!activeOrder?.id || !isNetworkConnected) return;

        console.log('[useOrderManagement] Suscribiendo a viaje activo:', activeOrder.id);
        const unsub = subscribeToOrderUpdates(
            activeOrder.id,
            (updated) => {
                // Solo reaccionar a cancelaciones EXTERNAS (ej. el pasajero cancela)
                // NO sincronizar estados que el propio conductor está manejando
                // para evitar el efecto rebote/resorte en la app del cliente.
                if (updated.status === 'CANCELLED') {
                    setActiveOrder(null);
                    setDriverStatus('ONLINE');
                    console.log('[useOrderManagement] Viaje cancelado externamente');
                }
                // Para cualquier otro cambio, actualizar silenciosamente la orden
                // sin tocar el driverStatus local
                else {
                    setActiveOrder(updated);
                }
            },
            (err) => console.warn('Order update sub error', err),
        );
        return unsub;
    }, [activeOrder?.id, setActiveOrder, isNetworkConnected]);

    // ── Suscripción: actualizaciones del vehículo ─────────────────────────────
    useEffect(() => {
        if (!car?.id || !isNetworkConnected) return;

        const unsub = subscribeToCarUpdates(
            car.id,
            (updated) => {
                setCar(updated);
                if (!activeOrder) {
                    setDriverStatus(updated.isActive ? 'ONLINE' : 'OFFLINE');
                }
            },
            (err) => console.warn('Car update sub error', err),
        );
        return unsub;
    }, [car?.id, activeOrder, setCar, setDriverStatus, isNetworkConnected]);

    // ── Fetch inicial cuando el conductor se pone Online ──────────────────────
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
        markOrderArrived,
        markOrderCompleted,
        finishCompletedFlow,
        handleCancelTrip,
    };
}
