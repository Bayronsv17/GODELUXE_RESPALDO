import { useState, useEffect, useCallback } from 'react';
import { client } from '../services/amplifyConfig';
import { getOrderById, listNewOrders, listUnfulfilledOrders } from '../graphql/queries';
import { updateCar, updateOrder } from '../graphql/mutations';
import { onCreateOrder, onUpdateCarById, onUpdateOrderById } from '../graphql/subscriptions';
import { calculateFare } from '../utils/fareUtils';
import { Car, DriverStatus, Order } from '../types';

interface UseOrderManagementProps {
    car: Car | null;
    setCar: React.Dispatch<React.SetStateAction<Car | null>>;
    earningsMultiplier: number;
    travelInfoDistance?: number;
    clearTravelInfo: () => void;
}

export function useOrderManagement({ car, setCar, earningsMultiplier, travelInfoDistance, clearTravelInfo }: UseOrderManagementProps) {
    const [driverStatus, setDriverStatus] = useState<DriverStatus>('OFFLINE');
    const [ordersQueue, setOrdersQueue] = useState<Order[]>([]);
    const [activeOrder, setActiveOrder] = useState<Order | null>(null);
    const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
    const [totalEarnings, setTotalEarnings] = useState(0);
    const [isTogglingAvailability, setIsTogglingAvailability] = useState(false);

    const isOnline = driverStatus !== 'OFFLINE';

    const fetchNewOrders = useCallback(async () => {
        try {
            const { data }: any = await client.graphql({ query: listNewOrders });
            const items: Order[] = data?.listOrders?.items ?? [];
            setOrdersQueue((prev) => {
                const byId = new Map<string, Order>();
                prev.forEach((order) => byId.set(order.id, order));
                items.forEach((order) => byId.set(order.id, order));
                return Array.from(byId.values());
            });
        } catch (error) {
            console.warn('Error fetching new orders', error);
        }
    }, []);

    const bootstrapOpenOrders = useCallback(async (resolvedCar: Car) => {
        try {
            const { data }: any = await client.graphql({ query: listUnfulfilledOrders });
            const openOrders: Order[] = (data?.listOrders?.items ?? []).filter(Boolean);

            const assignedActiveOrder = openOrders.find(
                (order) =>
                    order.carId === resolvedCar.id &&
                    (order.status === 'PICKING_UP_CLIENT' || order.status === 'STARTED'),
            );

            if (assignedActiveOrder) {
                setActiveOrder(assignedActiveOrder);
                setDriverStatus(assignedActiveOrder.status === 'STARTED' ? 'STARTED' : 'PICKING_UP_CLIENT');
            } else if (resolvedCar.orderID) {
                const orderRes: any = await client.graphql({
                    query: getOrderById,
                    variables: { id: resolvedCar.orderID },
                });
                const order = orderRes?.data?.getOrder as Order | null;
                if (order && order.status !== 'COMPLETED' && order.status !== 'CANCELLED') {
                    setActiveOrder(order);
                    setDriverStatus(order.status === 'STARTED' ? 'STARTED' : 'PICKING_UP_CLIENT');
                }
            }

            const pendingQueue = openOrders.filter((order) => order.status === 'NEW' && !order.carId);
            setOrdersQueue((prev) => {
                const byId = new Map<string, Order>();
                prev.forEach((order) => byId.set(order.id, order));
                pendingQueue.forEach((order) => byId.set(order.id, order));
                return Array.from(byId.values());
            });
        } catch (error) {
            console.warn('Error bootstrapping open orders', error);
        }
    }, []);

    const toggleAvailability = async () => {
        if (!car || isTogglingAvailability) return;

        const nextActive = !isOnline;
        const previousCar = car;
        const previousStatus = driverStatus;
        const previousOrdersQueue = ordersQueue;

        setIsTogglingAvailability(true);
        setDriverStatus(nextActive ? 'ONLINE' : 'OFFLINE');
        setCar((prev) => (prev ? { ...prev, isActive: nextActive } : prev));

        if (!nextActive) {
            setOrdersQueue([]);
        }

        try {
            const { data }: any = await client.graphql({
                query: updateCar,
                variables: { input: { id: car.id, isActive: nextActive } },
            });

            if (data?.updateCar) setCar(data.updateCar);

            if (nextActive) {
                fetchNewOrders();
            } else {
                setActiveOrder(null);
            }
        } catch (error) {
            console.warn('Error toggling availability', error);
            setCar(previousCar);
            setDriverStatus(previousStatus);
            setOrdersQueue(previousOrdersQueue);
        } finally {
            setIsTogglingAvailability(false);
        }
    };

    const handleAccept = async () => {
        if (!car || ordersQueue.length === 0) return;
        const selectedOrder = ordersQueue[0];
        try {
            const { data }: any = await client.graphql({
                query: updateOrder,
                variables: {
                    input: { id: selectedOrder.id, status: 'PICKING_UP_CLIENT', carId: car.id },
                },
            });

            await client.graphql({
                query: updateCar,
                variables: { input: { id: car.id, orderID: selectedOrder.id } },
            });

            const accepted = data?.updateOrder as Order;
            setActiveOrder(accepted ?? { ...selectedOrder, status: 'PICKING_UP_CLIENT', carId: car.id });
            clearTravelInfo();
            setOrdersQueue((prev) => prev.filter((order) => order.id !== selectedOrder.id));
            setDriverStatus('PICKING_UP_CLIENT');
        } catch (error) {
            console.warn('Error accepting order', error);
        }
    };

    const handleDecline = () => {
        setOrdersQueue((prev) => prev.slice(1));
    };

    const markOrderStarted = async () => {
        if (!activeOrder) return;
        try {
            const { data }: any = await client.graphql({
                query: updateOrder,
                variables: { input: { id: activeOrder.id, status: 'STARTED' } },
            });
            setActiveOrder(data?.updateOrder ?? activeOrder);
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

            const { data }: any = await client.graphql({
                query: updateOrder,
                variables: { input: { id: activeOrder.id, status: 'COMPLETED' } },
            });
            await client.graphql({
                query: updateCar,
                variables: { input: { id: car.id, orderID: null } },
            });
            setTotalEarnings((prev) => prev + completedFare);

            // Set completed order to trigger TripSummary UI instead of immediately clearing it
            const finishedOrder = data?.updateOrder ?? activeOrder;
            setCompletedOrder({ ...finishedOrder, fareTotal: completedFare });

            setActiveOrder(null);
            setDriverStatus('OFFLINE'); // Pausing new orders until flow completes
            clearTravelInfo();
            // Don't auto-fetch new orders here anymore, wait until review flow finishes
            if (data?.updateOrder) setOrdersQueue((prev) => prev);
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
            await client.graphql({
                query: updateOrder,
                variables: {
                    input: { id: activeOrder.id, status: 'CANCELLED' }
                },
            });
            await client.graphql({
                query: updateCar,
                variables: { input: { id: car.id, orderID: null } },
            });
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
                if (order && order.status === 'NEW') {
                    setOrdersQueue((prev) => {
                        if (prev.some((existing) => existing.id === order.id)) {
                            return prev;
                        }
                        return [...prev, order];
                    });
                }
            },
            error: (err: any) => console.warn('Order subscription error', err),
        });

        return () => sub.unsubscribe();
    }, [isOnline, car]);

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
    }, [activeOrder?.id]);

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
                    setDriverStatus(updated.isActive ? 'ONLINE' : 'OFFLINE');
                }
            },
            error: (err: any) => console.warn('Car update sub error', err),
        });

        return () => sub.unsubscribe();
    }, [car?.id, activeOrder, setCar]);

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
