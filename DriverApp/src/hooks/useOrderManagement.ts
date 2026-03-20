import { useEffect, useCallback } from 'react';
import { 
  updateDriverCar, 
  updateOrderData, 
  fetchNewOrders as apiFetchNewOrders, 
  fetchUnfulfilledOrders as apiFetchUnfulfilledOrders,
  getOrder
} from '../services/amplifyDataService';
import { client } from '../services/amplifyConfig';
import { onCreateOrder, onUpdateCarById, onUpdateOrderById } from '../graphql/subscriptions';
import { calculateFare } from '../utils/fareUtils';
import { Car, Order } from '../types';
import { useOrderStore } from '../store/useOrderStore';

interface UseOrderManagementProps {
    car: Car | null;
    setCar: React.Dispatch<React.SetStateAction<Car | null>>;
    earningsMultiplier: number;
    travelInfoDistance?: number;
    clearTravelInfo: () => void;
}

export function useOrderManagement({ car, setCar, earningsMultiplier, travelInfoDistance, clearTravelInfo }: UseOrderManagementProps) {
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

    const fetchNewOrders = useCallback(async () => {
        try {
            const items = await apiFetchNewOrders();
            setOrdersQueue(items);
        } catch (error) {
            console.warn('Error fetching new orders', error);
        }
    }, [setOrdersQueue]);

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
            const accepted = await updateOrderData({ id: selectedOrder.id, status: 'ACCEPTED', carId: car.id });
            await updateDriverCar({ id: car.id, orderID: selectedOrder.id });

            setActiveOrder(accepted ?? { ...selectedOrder, status: 'ACCEPTED', carId: car.id });
            clearTravelInfo();
            setOrdersQueue(ordersQueue.filter((order) => order.id !== selectedOrder.id));
            setDriverStatus('ACCEPTED');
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

        const sub = (client.graphql({ query: onCreateOrder }) as any).subscribe({
            next: ({ data }: any) => {
                const order: Order | undefined = data?.onCreateOrder;
                if (order && order.status === 'PENDING') {
                    addOrderToQueue(order);
                }
            },
            error: (err: any) => console.warn('Order subscription error', err),
        });

        return () => sub.unsubscribe();
    }, [isOnline, car, addOrderToQueue]);

    useEffect(() => {
        if (!activeOrder?.id) return;

        const sub = (client.graphql({
            query: onUpdateOrderById,
            variables: { filter: { id: { eq: activeOrder.id } } },
        }) as any).subscribe({
            next: ({ data }: any) => {
                const updated: Order | undefined = data?.onUpdateOrder;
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

        const sub = (client.graphql({
            query: onUpdateCarById,
            variables: { filter: { id: { eq: car.id } } },
        }) as any).subscribe({
            next: ({ data }: any) => {
                const updated: Car | undefined = data?.onUpdateCar;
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

