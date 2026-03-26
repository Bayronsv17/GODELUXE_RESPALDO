import { useEffect, useCallback } from 'react';
import { Alert } from 'react-native';
import { 
  updateDriverCar, 
  updateOrderData, 
  fetchNewOrders as apiFetchNewOrders, 
  fetchUnfulfilledOrders as apiFetchUnfulfilledOrders,
  getOrder
} from '../services/amplifyDataService';
import { client } from '../services/amplifyConfig';
import { calculateFare } from '../utils/fareUtils';
import { haversineDistanceKm } from '../utils/locationUtils';
import { Car, Order } from '../types';
import { useOrderStore } from '../store/useOrderStore';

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
    } = useOrderStore();

    const isOnline = driverStatus !== 'OFFLINE';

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
            
            // SIMULACION: Inyectar un viaje si la cola está vacía para probar el flujo
            if (nearby.length === 0 && driverLocation) {
                const simulatedOrder: Order = {
                    id: `simulated-${Date.now()}`,
                    status: 'PENDING',
                    type: 'GoDeluxe',
                    fareTotal: 150.00,
                    passengerUsername: 'SimulatedPassenger',
                    createdAt: new Date().toISOString(),
                    // Tepic, Nayarit Coordinates provided by user
                    originLat: 21.467586,
                    originLng: -104.833489, 
                    destLat: 21.468220,
                    destLng: -104.800601,
                    preferences: ['quiet_ride', 'cold_ac']
                };
                nearby.push(simulatedOrder);
            }
            
            setOrdersQueue(nearby);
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
                fetchNewOrders();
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
        if (!car || ordersQueue.length === 0) return;
        const selectedOrder = ordersQueue[0];
        try {
            if (selectedOrder.id.startsWith('simulated-')) {
                const acceptedOrder = { ...selectedOrder, status: 'ACCEPTED', carId: car.id };
                setActiveOrder(acceptedOrder as any);
                clearTravelInfo();
                setOrdersQueue(ordersQueue.filter((order) => order.id !== selectedOrder.id));
                setDriverStatus('PICKING_UP_CLIENT');
                return;
            }

            // Concurrency Check
            const currentOrder = await getOrder(selectedOrder.id);
            if (!currentOrder || currentOrder.status !== 'PENDING' || currentOrder.carId) {
                setOrdersQueue(ordersQueue.filter((order) => order.id !== selectedOrder.id));
                Alert.alert('Viaje no disponible', 'Lo sentimos, este viaje ya fue aceptado por otro conductor o fue cancelado.');
                return;
            }

            const accepted = await updateOrderData({ id: selectedOrder.id, status: 'ACCEPTED', carId: car.id });
            await updateDriverCar({ id: car.id, orderID: selectedOrder.id });

            setActiveOrder(accepted ?? { ...selectedOrder, status: 'ACCEPTED', carId: car.id });
            clearTravelInfo();
            setOrdersQueue(ordersQueue.filter((order) => order.id !== selectedOrder.id));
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

            if (activeOrder.id.startsWith('simulated-')) {
                const finishedOrder = { ...activeOrder, status: 'COMPLETED' };
                setTotalEarnings((prev) => prev + completedFare);
                setCompletedOrder({ ...finishedOrder, fareTotal: completedFare } as any);
                setActiveOrder(null);
                setDriverStatus('OFFLINE'); 
                clearTravelInfo();
                return;
            }

            const finishedOrder = await updateOrderData({ id: activeOrder.id, status: 'COMPLETED' });
            await updateDriverCar({ id: car.id, orderID: null });
            
            setTotalEarnings((prev) => prev + completedFare);

            setCompletedOrder({ ...finishedOrder, fareTotal: completedFare });
            setActiveOrder(null);
            setDriverStatus('OFFLINE'); 
            clearTravelInfo();
        } catch (error) {
            console.warn('Error completing order', error);
        }
    };

    const finishCompletedFlow = () => {
        setCompletedOrder(null);
        setDriverStatus('ONLINE');
        fetchNewOrders();
    };

    const handleCancelTrip = async (reason: string) => {
        if (!activeOrder || !car) return;
        try {
            if (activeOrder.id.startsWith('simulated-')) {
                setActiveOrder(null);
                setDriverStatus('ONLINE');
                clearTravelInfo();
                fetchNewOrders();
                return;
            }

            await updateOrderData({ id: activeOrder.id, status: 'CANCELLED' });
            await updateDriverCar({ id: car.id, orderID: null });
            
            setActiveOrder(null);
            setDriverStatus('ONLINE');
            clearTravelInfo();
            fetchNewOrders();
        } catch (error) {
            console.warn('Error cancelling trip', error);
        }
    };

    useEffect(() => {
        if (!isOnline || !car) return;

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
    }, [isOnline, car, addOrderToQueue, isWithinRadius]);

    useEffect(() => {
        if (!activeOrder?.id) return;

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
    }, [activeOrder?.id, setActiveOrder]);

    useEffect(() => {
        if (!car?.id) return;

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
    }, [car?.id, activeOrder, setCar, setDriverStatus]);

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

