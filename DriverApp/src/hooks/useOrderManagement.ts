import { useEffect, useCallback, useState, useRef } from 'react';
import { Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import {
    updateDriverCar,
    updateOrderData,
    fetchNewOrders as apiFetchNewOrders,
    fetchUnfulfilledOrders as apiFetchUnfulfilledOrders,
    getOrder,
    updateDriverLocation,
    listUserCars,
    createDriverCar,
    subscribeToNewOrders,
    subscribeToOrderUpdates,
    subscribeToAllOrderUpdates,
    subscribeToCarUpdates,
    fetchAllOrdersByCar,
    describeAppSyncError,
} from '../services/amplifyDataService';
import { settleWalletTrip } from '../services/walletService';
import { calculateFare } from '../utils/fareUtils';
import { haversineDistanceKm } from '../utils/locationUtils';
import { isOrderCompatible, normalizeServiceType } from '../constants/driverConstants';
import { Car, Order } from '../types';
import { VehicleTier } from '../types/driver';
import { useOrderStore } from '../store/useOrderStore';
import { useChatStore } from '../store/useChatStore';
import { useDriverStore } from '../store/useDriverStore';

import { enterDrivingMode, exitDrivingMode } from '../services/dndService';
import { APP_CONFIG } from '../config/appConfig';
import { reverseGeocode } from '../utils/geocodingUtils';
import { fetchAuthSession } from 'aws-amplify/auth';
import { capturePaymentIntent } from '../services/paymentService';


/** Radio máximo en km — el conductor solo ve órdenes dentro de este radio. */
const GEOFENCE_RADIUS_KM = 20;
const PAYMENT_INTENT_LOOKUP_ATTEMPTS = 3;
const PAYMENT_INTENT_LOOKUP_DELAY_MS = 700;
const ORDER_DISCOVERY_POLL_MS = 5000;

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const orderDiagnostics = (..._args: unknown[]) => {
    void _args;
};

type ServerOrderStatus = NonNullable<Order['status']>;

const ORDER_STATUS_RANK: Record<ServerOrderStatus, number> = {
    PENDING: 0,
    ACCEPTED: 1,
    ARRIVED: 2,
    IN_PROGRESS: 3,
    COMPLETED: 4,
    CANCELLED: 4,
};

const isTerminalOrderStatus = (status?: Order['status'] | null) =>
    status === 'COMPLETED' || status === 'CANCELLED';

const isRegressiveOrderStatus = (current?: Order['status'] | null, incoming?: Order['status'] | null) => {
    if (!current || !incoming) return false;
    if (current === incoming) return false;
    if (isTerminalOrderStatus(current)) return true;
    if (incoming === 'COMPLETED' || incoming === 'CANCELLED') return false;
    return ORDER_STATUS_RANK[incoming] < ORDER_STATUS_RANK[current];
};

const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<ServerOrderStatus, ServerOrderStatus[]> = {
    PENDING: ['ACCEPTED', 'CANCELLED'],
    ACCEPTED: ['ARRIVED', 'CANCELLED'],
    ARRIVED: ['IN_PROGRESS', 'CANCELLED'],
    IN_PROGRESS: ['COMPLETED'],
    COMPLETED: [],
    CANCELLED: [],
};

const canSendOrderStatusTransition = (current: Order['status'] | null | undefined, next: ServerOrderStatus) => {
    if (!current) return true;
    return ALLOWED_ORDER_STATUS_TRANSITIONS[current]?.includes(next) ?? false;
};

const logIgnoredRegressiveOrderUpdate = (
    orderId: string,
    current: Order['status'] | null | undefined,
    incoming: Order['status'] | null | undefined,
    source: string,
) => {
    orderDiagnostics('order_status_transition_ignored', {
        orderId,
        fromStatus: current ?? null,
        toStatus: incoming ?? null,
        source,
        reason: 'regressive_order_update_ignored',
    });
};

const isGenericLocationLabel = (value?: string | null) => {
    if (!value) return true;
    const normalized = value
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

    return (
        normalized === 'ubicacion actual' ||
        normalized === 'mi ubicacion' ||
        normalized === 'current location'
    );
};

const isExplicitCashPaymentStatus = (paymentStatus?: string | null) => {
    const normalized = (paymentStatus ?? '').trim().toUpperCase();
    return normalized === 'CASH' || normalized === 'CASH_CAPTURED';
};

const shouldCaptureAsCashOnCompletion = (paymentStatus?: string | null) => {
    const normalized = (paymentStatus ?? '').trim().toUpperCase();
    return isExplicitCashPaymentStatus(normalized) ||
        normalized === '' ||
        normalized === 'PAYMENT_PENDING' ||
        normalized === 'NO_PAYMENT_INTENT';
};

const isCardLikePaymentStatus = (paymentStatus?: string | null) => {
    const normalized = (paymentStatus ?? '').trim().toUpperCase();
    return normalized === 'AUTHORIZED' ||
        normalized === 'PENDING_CAPTURE' ||
        normalized === 'SUCCEEDED' ||
        normalized === 'PROCESSING' ||
        normalized === 'REQUIRES_CAPTURE';
};

interface DriverPosition {
    latitude: number;
    longitude: number;
}

interface UseOrderManagementProps {
    car: Car | null;
    setCar: (car: Car | null) => void;
    earningsMultiplier: number;
    /** Tier del conductor — determina qué tipos de viaje puede aceptar */
    vehicleTier?: VehicleTier;
    travelInfoDistance?: number;
    clearTravelInfo: () => void;
    /** Ubicación actual del conductor — usada para el filtro geográfico y GPS */
    driverLocation?: DriverPosition | null;
    /** UUID de Cognito (driverId) — mantenido por compatibilidad */
    driverId?: string;
}

export function useOrderManagement({ car, setCar, earningsMultiplier, vehicleTier, travelInfoDistance, clearTravelInfo, driverLocation, driverId }: UseOrderManagementProps) {
    const { t } = useTranslation();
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
        completedOrderId,
        setCompletedOrderId,
        totalEarnings,
        setTotalEarnings,
        isTogglingAvailability,
        setIsTogglingAvailability,
        declineOrder,
        declinedOrderTimestamps,
    } = useOrderStore();

    const isOnline = driverStatus !== 'OFFLINE';

    const isCriticalTripSyncError = (error: unknown, code: string) =>
        error instanceof Error && error.message === code;

    // ── Timer GPS (30 segundos) — actualiza posición vía AppSync ──────────────
    const gpsIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const declineTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
    const isFetchingOrdersRef = useRef(false);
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
    }, [car?.id]);

    const stopGpsTimer = useCallback(() => {
        if (gpsIntervalRef.current) {
            clearInterval(gpsIntervalRef.current);
            gpsIntervalRef.current = null;
        }
    }, []);

    useEffect(() => {
        return () => stopGpsTimer();
    }, [stopGpsTimer]);

    // ── Carga inicial de métricas reales (Viajes y Horas de hoy) ──────────────
    useEffect(() => {
        if (!car?.id) return;
        fetchAllOrdersByCar(car.id).then((orders) => {
            useOrderStore.getState().setAllOrdersCache(orders);
        }).catch((err) => void 0);
    }, [car?.id]);

    // ── Suscripción persistente: mensajes del viaje ──────────────────────────
    // Escucha mensajes durante todo el viaje, esté el chat abierto o cerrado.
    // Alimenta el useChatStore para que la UI se actualice instantáneamente.
    const chatSubRef = useRef<{ unsubscribe: () => void } | null>(null);

    useEffect(() => {
        if (!activeOrder?.id) {
            if (chatSubRef.current) {
                chatSubRef.current.unsubscribe();
                chatSubRef.current = null;
            }
            return;
        }

        const orderId = activeOrder.id;

        // Evitar suscripción duplicada
        if (chatSubRef.current) return;


        try {
            const { subscribeToOrderMessages } = require('../services/chatMessagingService');

            const sub = subscribeToOrderMessages({
                orderId,
                onMessage: (msg: any, isDriverMsg: boolean) => {
                    useChatStore.getState().addMessage(orderId, msg, isDriverMsg);
                },
                onError: (err: any) => {
                    void 0;
                    chatSubRef.current = null;
                },
            });

            chatSubRef.current = sub;
        } catch (e) {
            void 0;
        }

        return () => {
            if (chatSubRef.current) {
                chatSubRef.current.unsubscribe();
                chatSubRef.current = null;
            }
        };
    }, [activeOrder?.id]);

    // ── Suscripción persistente: mensajes de soporte/emergencia ───────────────
    const supportSubRef = useRef<{ unsubscribe: () => void } | null>(null);

    useEffect(() => {
        if (!driverId) {
            if (supportSubRef.current) {
                supportSubRef.current.unsubscribe();
                supportSubRef.current = null;
            }
            return;
        }

        const supportChannelId = `support-${driverId}`;

        if (supportSubRef.current) return;


        try {
            const { subscribeToOrderMessages } = require('../services/chatMessagingService');

            const sub = subscribeToOrderMessages({
                orderId: supportChannelId,
                onMessage: (msg: any, isDriverMsg: boolean) => {
                    useChatStore.getState().addMessage(supportChannelId, msg, isDriverMsg);
                },
                onError: (err: any) => {
                    void 0;
                    supportSubRef.current = null;
                },
            });

            supportSubRef.current = sub;
        } catch (e) {
            void 0;
        }

        return () => {
            if (supportSubRef.current) {
                supportSubRef.current.unsubscribe();
                supportSubRef.current = null;
            }
        };
    }, [driverId]);

    // ── Estado de red ──────────────────────────────────────────────────────────
    const isNetworkConnected = useOfflineQueueStore(state => state.isConnected);



    /** Filtra una orden por radio geográfico. */
    const isWithinRadius = useCallback((order: Order): boolean => {
        const loc = driverLocationRef.current;
        if (!loc) return true;
        const lat = order.originLatitude;
        const lng = order.originLongitude;
        if (lat == null || lng == null) return true;
        const distKm = haversineDistanceKm(
            loc.latitude,
            loc.longitude,
            lat,
            lng,
        );
        return distKm <= GEOFENCE_RADIUS_KM;
    }, []); // Usamos ref interno para evitar re-crear la función al movernos

    /** Filtra una orden por servicio canonico; no hay compatibilidad jerarquica. */
    const isCompatibleTier = useCallback((order: Order): boolean => {
        if (!vehicleTier || !order.type) return false;
        return isOrderCompatible(vehicleTier, order.type);
    }, [vehicleTier]);

    const enrichOrders = useCallback(async (orders: Order[]): Promise<Order[]> => {
        return Promise.all(orders.map(async (o) => {
            const shouldResolveOrigin = isGenericLocationLabel(o.originAddress);
            const shouldResolveDestination = isGenericLocationLabel(o.destAddress);

            if (!shouldResolveOrigin && !shouldResolveDestination) return o;

            const [originAddr, destAddr] = await Promise.all([
                shouldResolveOrigin ? reverseGeocode(o.originLatitude, o.originLongitude) : Promise.resolve(o.originAddress),
                shouldResolveDestination ? reverseGeocode(o.destLatitude, o.destLongitude) : Promise.resolve(o.destAddress)
            ]);

            return { ...o, originAddress: originAddr, destAddress: destAddr };
        }));
    }, []);

    const fetchNewOrders = useCallback(async () => {
        if (isFetchingOrdersRef.current) {
            orderDiagnostics('fetch_orders_skipped_overlap');
            return;
        }
        isFetchingOrdersRef.current = true;

        try {
            const items = await apiFetchNewOrders(vehicleTier);
            const loc = driverLocationRef.current;
            const eligible: Order[] = [];

            items.forEach((order) => {
                const declinedAt = declinedOrderTimestamps[order.id];
                const isRecentlyDeclined = Boolean(declinedAt && (Date.now() - declinedAt < 120000));
                const tierCompatible = isCompatibleTier(order);
                const driverService = normalizeServiceType(vehicleTier);
                const orderService = normalizeServiceType(order.type);
                const distanceKm = loc
                    ? haversineDistanceKm(loc.latitude, loc.longitude, order.originLatitude, order.originLongitude)
                    : null;

                if (!tierCompatible) {
                    orderDiagnostics('order_filtered', {
                        orderId: order.id,
                        reason: orderService ? 'filtered_by_service' : 'unknown_service_type',
                        orderType: order.type,
                        orderService,
                        vehicleTier,
                        driverService,
                        status: order.status,
                        carId: order.carId ?? null,
                        distanceKm,
                    });
                    return;
                }

                if (isRecentlyDeclined) {
                    orderDiagnostics('order_filtered', {
                        orderId: order.id,
                        reason: 'filtered_by_decline_cooldown',
                        status: order.status,
                        carId: order.carId ?? null,
                        cooldownMsRemaining: 120000 - (Date.now() - (declinedAt ?? 0)),
                        distanceKm,
                    });
                    return;
                }

                eligible.push(order);
            });

            const nearby = eligible.filter(isWithinRadius);
            const visibleOrders = nearby.length > 0 ? nearby : eligible;
            const nearbyIds = new Set(nearby.map(order => order.id));

            eligible.forEach((order) => {
                if (nearbyIds.has(order.id)) return;
                const distanceKm = loc
                    ? haversineDistanceKm(loc.latitude, loc.longitude, order.originLatitude, order.originLongitude)
                    : null;
                orderDiagnostics('order_filtered', {
                    orderId: order.id,
                    reason: nearby.length > 0 ? 'filtered_by_radius' : 'outside_radius_kept_no_nearby',
                    status: order.status,
                    carId: order.carId ?? null,
                    orderType: order.type,
                    vehicleTier,
                    distanceKm,
                    radiusKm: GEOFENCE_RADIUS_KM,
                });
            });

            const revalidatedOrders = await Promise.all(visibleOrders.map(async (order) => {
                try {
                    const fresh = await getOrder(order.id);
                    if (!fresh) {
                        orderDiagnostics('order_filtered', {
                            orderId: order.id,
                            reason: 'revalidation_missing_order',
                        });
                        return null;
                    }
                    if (fresh.status !== 'PENDING') {
                        orderDiagnostics('order_filtered', {
                            orderId: order.id,
                            reason: 'revalidation_not_pending',
                            status: fresh.status,
                            carId: fresh.carId ?? null,
                        });
                        return null;
                    }
                    if (fresh.carId) {
                        orderDiagnostics('order_filtered', {
                            orderId: order.id,
                            reason: 'revalidation_has_carId',
                            status: fresh.status,
                            carId: fresh.carId,
                        });
                        return null;
                    }
                    return fresh;
                } catch (error) {
                    orderDiagnostics('order_revalidation_error', {
                        orderId: order.id,
                        message: describeAppSyncError(error, 'No se pudo revalidar la orden'),
                    });
                    return order.status === 'PENDING' && !order.carId ? order : null;
                }
            }));
            const availableOrders = revalidatedOrders.filter((order): order is Order => Boolean(order));
            const enriched = await enrichOrders(availableOrders);

            const currentIds = useOrderStore.getState().ordersQueue.map(o => o.id).join(',');
            const nextIds = enriched.map(o => o.id).join(',');

            orderDiagnostics('fetch_orders_cycle', {
                pending_total: items.length,
                eligible_total: eligible.length,
                nearby_total: nearby.length,
                visible_total: visibleOrders.length,
                revalidated_total: availableOrders.length,
                queue_total: enriched.length,
                activeOrderId: useOrderStore.getState().activeOrder?.id ?? null,
                driverStatus: useOrderStore.getState().driverStatus,
                isNetworkConnected,
                driverLatitude: loc?.latitude ?? null,
                driverLongitude: loc?.longitude ?? null,
                vehicleTier: vehicleTier ?? null,
            });

            if (currentIds !== nextIds) {
                setOrdersQueue(enriched);
                orderDiagnostics('queue_updated', {
                    previousIds: currentIds,
                    nextIds,
                    queue_total: enriched.length,
                });
            }
        } catch (error) {
            orderDiagnostics('fetch_orders_error', {
                message: describeAppSyncError(error, 'No se pudieron obtener viajes pendientes'),
            });
        } finally {
            isFetchingOrdersRef.current = false;
        }
    }, [setOrdersQueue, isWithinRadius, isCompatibleTier, declinedOrderTimestamps, enrichOrders, isNetworkConnected, vehicleTier]);

    useEffect(() => {
        if (isNetworkConnected && isOnline) {
            orderDiagnostics('network_online_fetch_triggered', {
                driverStatus: useOrderStore.getState().driverStatus,
                activeOrderId: useOrderStore.getState().activeOrder?.id ?? null,
            });
            void fetchNewOrders();
        }
    }, [isNetworkConnected, isOnline, fetchNewOrders]);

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
                const [enriched] = await enrichOrders([active]);
                setActiveOrder(enriched);
                // Mapear el status del backend al status local del DriverApp
                if (active.status === 'IN_PROGRESS') {
                    setDriverStatus('STARTED');
                } else if (active.status === 'ARRIVED') {
                    setDriverStatus('ARRIVED');
                } else {
                    setDriverStatus('ACCEPTED');
                }
            }

            const pendingQueue = openOrders.filter((o) => {
                const declinedAt = declinedOrderTimestamps[o.id];
                const isRecentlyDeclined = declinedAt && (Date.now() - declinedAt < 120000);
                return o.status === 'PENDING' && !o.carId && isCompatibleTier(o) && !isRecentlyDeclined;
            });
            const enrichedQueue = await enrichOrders(pendingQueue);
            setOrdersQueue(enrichedQueue);
        } catch (error) {
            void 0;
        }
    }, [setActiveOrder, setDriverStatus, setOrdersQueue, enrichOrders, isCompatibleTier, driverLocation]);

    const toggleAvailability = async () => {
        if (isTogglingAvailability) return;

        if (activeOrder) {
            Alert.alert(
                t('orderAlerts.activeTripTitle', 'Active trip'),
                t('orderAlerts.activeTripAvailability', 'You cannot change availability or disconnect while you have an active trip.')
            );
            return;
        }

        let currentCar = car;
        let carRecoveryError: unknown = null;
        const resolvedDriverId = driverId || useDriverStore.getState().driverAccount?.userId;

        // Si no hay coche en el estado, intentar recuperarlo de AWS antes de rendirse
        if (!currentCar && resolvedDriverId) {
            try {
                const cars = await listUserCars(resolvedDriverId);
                if (cars && cars.length > 0) {
                    currentCar = cars[0];
                    setCar(currentCar);
                }
            } catch (e) {
                carRecoveryError = e;
                void 0;
            }

            if (!currentCar) {
                try {
                    const created = await createDriverCar({
                        userId: resolvedDriverId,
                        type: normalizeServiceType(vehicleTier) ?? 'Go Taxi',
                        isActive: false,
                        latitude: driverLocation?.latitude ?? 0,
                        longitude: driverLocation?.longitude ?? 0,
                    });

                    if (created) {
                        currentCar = created;
                        setCar(created);
                    }
                } catch (e) {
                    carRecoveryError = e;
                    void 0;
                }
            }
        }

        if (!currentCar) {
            const reason = describeAppSyncError(carRecoveryError, 'driverId no disponible');
            Alert.alert(
                t('orderAlerts.profileErrorTitle', 'Profile error'),
                t('orderAlerts.profileErrorMessage', { reason })
            );
            return;
        }

        const nextActive = !isOnline;
        const driverAccount = useDriverStore.getState().driverAccount;
        if (nextActive && driverAccount?.isBlocked) {
            Alert.alert(
                t('orderAlerts.restrictedTitle', 'Restricted account'),
                t('orderAlerts.restrictedBalance', 'Settle your pending balance to receive trips again.')
            );
            return;
        }

        const previousCar = currentCar;
        const previousStatus = driverStatus;

        setIsTogglingAvailability(true);
        if (!nextActive) setOrdersQueue([]);

        try {
            // Actualizar disponibilidad en AppSync (isActive) y asegurar vinculación de usuario
            // Usamos currentCar.id para evitar error si car era null inicialmente
            const updatedCar = await updateDriverCar({
                id: currentCar.id,
                isActive: nextActive,
                userId: resolvedDriverId // Asegura que el cliente pueda encontrar nuestro nombre
            }, { allowOfflineQueue: false });

            if (updatedCar) {
                setCar(updatedCar);
            } else {
                setCar(currentCar ? { ...currentCar, isActive: nextActive } : null);
            }

            if (nextActive) {
                startGpsTimer();
                await fetchNewOrders();
            } else {
                stopGpsTimer();
                setActiveOrder(null);
            }

            // Aplicamos el cambio de estado en la UI una vez que todo tuvo éxito en la red
            setDriverStatus(nextActive ? 'ONLINE' : 'OFFLINE');
        } catch (error) {
            void 0;
            setCar(previousCar);
            setDriverStatus(previousStatus);
            if (!nextActive) stopGpsTimer();
            Alert.alert(t('orderAlerts.availabilityErrorTitle', 'Connection error'), t('orderAlerts.availabilityErrorMessage', 'We could not update your availability in real time. Check your internet connection and try again.'));
        } finally {
            setIsTogglingAvailability(false);
        }
    };

    const isAcceptingRef = useRef(false);
    const handleAccept = useCallback(async () => {
        if (isAcceptingRef.current || activeOrder) {
            return;
        }
        if (!car || ordersQueue.length === 0) return;
        const selectedOrder = ordersQueue[0];

        const isConditionalCheckFailed = (err: any) => {
            if (!err) return false;
            const errStr = String(err.message || err);
            return errStr.includes('ConditionalCheckFailedException') ||
                   (err.errorType && String(err.errorType).includes('ConditionalCheckFailedException'));
        };

        try {
            isAcceptingRef.current = true;

            // Actualizar orden y vehículo en AppSync de manera atómica y paralela (reducción del 66% en viajes de red secuenciales)
            orderDiagnostics('order_status_transition', {
                orderId: selectedOrder.id,
                fromStatus: selectedOrder.status ?? 'PENDING',
                toStatus: 'ACCEPTED',
                source: 'handleAccept',
            });

            const [acceptedRemoteOrder] = await Promise.all([
                updateOrderData(
                    { id: selectedOrder.id, status: 'ACCEPTED', carId: car.id },
                    { and: [{ status: { eq: 'PENDING' } }, { carId: { attributeExists: false } }] },
                    { allowOfflineQueue: false }
                ),
                updateDriverCar(
                    { id: car.id, orderID: selectedOrder.id },
                    { allowOfflineQueue: false }
                )
            ]);

            const acceptedOrder = {
                ...selectedOrder,
                ...acceptedRemoteOrder,
                status: 'ACCEPTED' as const,
                carId: car.id,
                fareTotal: acceptedRemoteOrder?.fareTotal ?? selectedOrder.fareTotal,
            };

            setActiveOrder(acceptedOrder);
            clearTravelInfo();
            setOrdersQueue([]);
            void enterDrivingMode();
            setDriverStatus('PICKING_UP_CLIENT');
        } catch (error: any) {
            void 0;

            // Revertir coche en segundo plano si la transacción falló
            try {
                await updateDriverCar(
                    { id: car.id, orderID: null },
                    { allowOfflineQueue: false }
                );
            } catch (revertErr) {
                void 0;
            }

            const isTaken = isConditionalCheckFailed(error);
            if (isTaken) {
                setOrdersQueue(ordersQueue.filter((o) => o.id !== selectedOrder.id));
                Alert.alert(
                    t('orderAlerts.unavailableTitle', 'Trip unavailable'),
                    t('orderAlerts.unavailableMessage', 'Sorry, this trip was already accepted by another driver or was canceled.')
                );
            } else {
                const message = isCriticalTripSyncError(error, 'OFFLINE_QUEUE_BLOCKED_UPDATE_ORDER') ||
                    isCriticalTripSyncError(error, 'OFFLINE_QUEUE_BLOCKED_UPDATE_CAR')
                    ? t('orderAlerts.acceptSyncError', 'We could not confirm trip acceptance with the server. The client does not see this change yet. Check your connection and try again.')
                    : t('orderAlerts.acceptErrorFallback', 'An error occurred while accepting the trip. Try again.');
                Alert.alert(t('orderAlerts.acceptErrorTitle', 'Could not accept trip'), message);
            }
        } finally {
            isAcceptingRef.current = false;
        }
    }, [activeOrder, car, ordersQueue, setOrdersQueue, setActiveOrder, clearTravelInfo, setDriverStatus]);

    const handleDecline = useCallback(() => {
        if (ordersQueue.length > 0) {
            const orderId = ordersQueue[0].id;
            declineOrder(orderId);

            // Iniciar temporizador local de 2 minutos para el cooldown del viaje rechazado
            if (declineTimersRef.current[orderId]) {
                clearTimeout(declineTimersRef.current[orderId]);
            }

            declineTimersRef.current[orderId] = setTimeout(async () => {
                delete declineTimersRef.current[orderId];

                // Si el conductor ya no está online, o está en medio de un viaje, no hacemos nada
                const currentStatus = useOrderStore.getState().driverStatus;
                const currentActive = useOrderStore.getState().activeOrder;
                if (currentStatus === 'OFFLINE' || currentActive) {
                    return;
                }

                try {
                    const freshOrder = await getOrder(orderId);

                    if (
                        freshOrder &&
                        freshOrder.status === 'PENDING' &&
                        !freshOrder.carId &&
                        isWithinRadius(freshOrder) &&
                        isCompatibleTier(freshOrder)
                    ) {
                        const [enriched] = await enrichOrders([freshOrder]);
                        addOrderToQueue(enriched);
                    }
                } catch (e) {
                    void 0;
                }
            }, 120000); // 2 minutos
        }
    }, [ordersQueue, declineOrder, isWithinRadius, isCompatibleTier, enrichOrders, addOrderToQueue]);

    const markOrderArrived = async () => {
        if (!activeOrder) return;
        const previousStatus = driverStatus;
        const previousOrder = activeOrder;


        if (!canSendOrderStatusTransition(activeOrder.status, 'ARRIVED')) {
            orderDiagnostics('order_status_transition_ignored', {
                orderId: activeOrder.id,
                fromStatus: activeOrder.status ?? null,
                toStatus: 'ARRIVED',
                source: 'markOrderArrived_invalid',
                reason: 'invalid_status_sequence',
            });
            return;
        }
// Actualización optimista de la interfaz
        const optimisticOrder = { ...activeOrder, status: 'ARRIVED' as const };
        setActiveOrder(optimisticOrder);
        setDriverStatus('ARRIVED');

        try {
            orderDiagnostics('order_status_transition', {
                orderId: activeOrder.id,
                fromStatus: activeOrder.status ?? previousStatus,
                toStatus: 'ARRIVED',
                source: 'markOrderArrived',
            });
            const updated = await updateOrderData(
                { id: activeOrder.id, status: 'ARRIVED' },
                { status: { eq: 'ACCEPTED' } },
                { allowOfflineQueue: false }
            );
            if (updated) {
                const currentActive = useOrderStore.getState().activeOrder;
                if (isRegressiveOrderStatus(currentActive?.status, updated.status)) {
                    logIgnoredRegressiveOrderUpdate(updated.id, currentActive?.status, updated.status, 'server_mutation_response');
                } else {
                    setActiveOrder({ ...currentActive, ...updated });
                }
            }
        } catch (error) {
            void 0;
            // Revertir estado local en caso de fallo
            setActiveOrder(previousOrder);
            setDriverStatus(previousStatus);
            Alert.alert(
                t('orderAlerts.updateTripTitle', 'Could not update trip'),
                t('orderAlerts.arrivedErrorMessage', 'We could not confirm with the server that you arrived. The passenger will not see that change yet.')
            );
        }
    };

    const markOrderStarted = async () => {
        if (!activeOrder) return;
        const previousStatus = driverStatus;
        const previousOrder = activeOrder;


        if (!canSendOrderStatusTransition(activeOrder.status, 'IN_PROGRESS')) {
            orderDiagnostics('order_status_transition_ignored', {
                orderId: activeOrder.id,
                fromStatus: activeOrder.status ?? null,
                toStatus: 'IN_PROGRESS',
                source: 'markOrderStarted_invalid',
                reason: 'invalid_status_sequence',
            });
            return;
        }
// Actualización optimista de la interfaz
        const optimisticOrder = { ...activeOrder, status: 'IN_PROGRESS' as const };
        setActiveOrder(optimisticOrder);
        setDriverStatus('STARTED');

        try {
            orderDiagnostics('order_status_transition', {
                orderId: activeOrder.id,
                fromStatus: activeOrder.status ?? previousStatus,
                toStatus: 'IN_PROGRESS',
                source: 'markOrderStarted',
            });
            const updated = await updateOrderData(
                { id: activeOrder.id, status: 'IN_PROGRESS' },
                { status: { eq: 'ARRIVED' } },
                { allowOfflineQueue: false }
            );
            if (updated) {
                const currentActive = useOrderStore.getState().activeOrder;
                if (isRegressiveOrderStatus(currentActive?.status, updated.status)) {
                    logIgnoredRegressiveOrderUpdate(updated.id, currentActive?.status, updated.status, 'server_mutation_response');
                } else {
                    setActiveOrder({ ...currentActive, ...updated });
                }
            }
        } catch (error) {
            void 0;
            // Revertir estado local en caso de fallo
            setActiveOrder(previousOrder);
            setDriverStatus(previousStatus);
            Alert.alert(
                t('orderAlerts.startErrorTitle', 'Could not start trip'),
                t('orderAlerts.startErrorMessage', 'We could not confirm with the server that the trip started. The passenger will not see that change yet.')
            );
        }
    };

    const resolveCompletionPayment = useCallback(async (
        orderId: string,
        localPaymentIntentId?: string | null,
        localPaymentStatus?: string | null,
    ): Promise<{ paymentIntentId: string | null; paymentStatus: string | null; latestOrder: Order | null }> => {
        let paymentIntentId = localPaymentIntentId?.trim() || null;
        let paymentStatus = localPaymentStatus ?? null;
        let latestOrder: Order | null = null;

        for (let attempt = 0; attempt < PAYMENT_INTENT_LOOKUP_ATTEMPTS; attempt += 1) {
            if (attempt > 0) {
                await delay(PAYMENT_INTENT_LOOKUP_DELAY_MS);
            }

            try {
                const fresh = await getOrder(orderId);
                if (fresh) {
                    latestOrder = fresh;
                    paymentIntentId = fresh.paymentIntentId?.trim() || paymentIntentId;
                    paymentStatus = fresh.paymentStatus ?? paymentStatus;
                }
            } catch (err) {
                void 0;
            }

            if (paymentIntentId || isExplicitCashPaymentStatus(paymentStatus)) {
                break;
            }
        }

        return { paymentIntentId, paymentStatus, latestOrder };
    }, []);

    const markOrderCompleted = async () => {
        if (!activeOrder || !car) return;
                if (!canSendOrderStatusTransition(activeOrder.status, 'COMPLETED')) {
            orderDiagnostics('order_status_transition_ignored', {
                orderId: activeOrder.id,
                fromStatus: activeOrder.status ?? null,
                toStatus: 'COMPLETED',
                source: 'markOrderCompleted_invalid',
                reason: 'invalid_status_sequence',
            });
            return;
        }
try {
            const completedFare = activeOrder.fareTotal || 0;
            const completedId = activeOrder.id;
            const resolvedPayment = await resolveCompletionPayment(
                completedId,
                activeOrder.paymentIntentId,
                activeOrder.paymentStatus,
            );
            const paymentIntentId = resolvedPayment.paymentIntentId;
            const shouldSettleAsCash = !paymentIntentId && shouldCaptureAsCashOnCompletion(resolvedPayment.paymentStatus);
            const initialPaymentStatus = paymentIntentId
                ? 'PENDING_CAPTURE'
                : isCardLikePaymentStatus(resolvedPayment.paymentStatus)
                    ? resolvedPayment.paymentStatus
                    : shouldSettleAsCash
                        ? 'CASH_CAPTURED'
                        : 'PAYMENT_PENDING';
            const orderForCompletion = resolvedPayment.latestOrder
                ? { ...activeOrder, ...resolvedPayment.latestOrder, status: activeOrder.status, fareTotal: completedFare }
                : activeOrder;

            // 1. Transición e interfaz optimista instantánea (<16ms)
            const optimisticFinishedOrder = {
                ...orderForCompletion,
                status: 'COMPLETED' as const,
                paymentIntentId: paymentIntentId || undefined,
                paymentStatus: initialPaymentStatus
            };

            setCompletedOrder(optimisticFinishedOrder);
            setActiveOrder(null);
            void exitDrivingMode();
            setDriverStatus('OFFLINE');
            clearTravelInfo();

            // 2. Actualización de estado en servidor en segundo plano
            orderDiagnostics('order_status_transition', {
                orderId: completedId,
                fromStatus: orderForCompletion.status ?? activeOrder.status ?? 'IN_PROGRESS',
                toStatus: 'COMPLETED',
                source: 'markOrderCompleted',
            });

            const completePromise = Promise.all([
                updateOrderData({
                    id: completedId,
                    status: 'COMPLETED',
                    paymentIntentId: paymentIntentId || undefined,
                    paymentStatus: initialPaymentStatus
                }, { status: { eq: 'IN_PROGRESS' } }, { allowOfflineQueue: false }),
                updateDriverCar({ id: car.id, orderID: null }, { allowOfflineQueue: false })
            ]).then(([finishedOrder]) => {
                setTotalEarnings((prev) => prev + completedFare, driverId);
                setCompletedOrder({ ...finishedOrder, fareTotal: completedFare });

                // Actualizar allOrdersCache localmente para reflejar el viaje al instante en métricas
                const currentCache = useOrderStore.getState().allOrdersCache;
                const updatedCache = [
                    ...currentCache.filter(o => o.id !== completedId),
                    { ...finishedOrder, fareTotal: completedFare }
                ];
                useOrderStore.getState().setAllOrdersCache(updatedCache);

                // Guardar el ID para suscribirse a actualizaciones post-completado (providerRating)
                setCompletedOrderId(completedId);
            });

            // 3. Captura del pago con Stripe en segundo plano de forma no-bloqueante
            if (paymentIntentId) {
                completePromise.then(() => {
                    const piId = paymentIntentId;
                        const amountCents = Math.round(completedFare * 100);

                        capturePaymentIntent(piId, amountCents, completedId)
                            .then(async (result) => {
                                let finalPaymentStatus = 'FAILED_CAPTURE';
                                if (result.success) {
                                    finalPaymentStatus = 'SUCCEEDED';
                                    // Registrar balance semanal. El dep�sito se procesa por job semanal.
                                    fetchAuthSession().then(session => {
                                        const driverToken = session.tokens?.idToken?.toString();
                                        if (driverToken) {
                                            settleWalletTrip(driverToken, completedId).then(settlement => {
                                                if (settlement.isBlocked) {
                                                    Alert.alert(t('orderAlerts.restrictedTitle', 'Restricted account'), t('orderAlerts.pendingBalanceMessage', 'Your account exceeded the allowed cash fee limit. Settle your balance to receive trips again.'));
                                                }
                                            }).catch(err => {
                                                void 0;
                                            });
                                        }
                                    }).catch(err => void 0);
                                } else {
                                    finalPaymentStatus = result.status || 'FAILED_CAPTURE';
                                    void 0;

                                    Alert.alert(
                                        t('orderAlerts.autoChargeFailedTitle', 'Automatic charge failed'),
                                        t('orderAlerts.autoChargeFailedMessage', { reason: result.error || t('orderAlerts.unknown', 'Unknown') }),
                                        [{ text: t('auth.understood', 'Got it') }]
                                    );
                                }

                                await updateOrderData({
                                    id: completedId,
                                    paymentStatus: finalPaymentStatus
                                }, undefined, { allowOfflineQueue: true }).catch(err => {
                                    void 0;
                                });
                            })
                            .catch((captureErr) => {
                                void 0;
                            });
                }).catch(err => void 0);
            } else if (shouldSettleAsCash) {
                completePromise.then(() => {
                    fetchAuthSession().then(session => {
                        const driverToken = session.tokens?.idToken?.toString();
                        if (!driverToken) return;

                        settleWalletTrip(driverToken, completedId).then(settlement => {
                            if (settlement.isBlocked) {
                                setDriverStatus('OFFLINE');
                                Alert.alert(
                                    t('orderAlerts.pendingBalanceTitle', 'Pending balance'),
                                    t('orderAlerts.pendingBalanceMessage', 'Your account exceeded the allowed cash fee limit. Settle your balance to receive trips again.'),
                                    [{ text: t('auth.understood', 'Got it') }]
                                );
                            }
                        }).catch(err => {
                            void 0;
                        });
                    }).catch(err => void 0);
                }).catch(err => void 0);
            } else {
                void 0;
            }

            // Limpiar caché de chat del viaje finalizado
            useChatStore.getState().clearChat(completedId);

            // Await completePromise para garantizar consistencia al desmontar
            await completePromise;

        } catch (error) {
            void 0;
            Alert.alert(
                t('orderAlerts.completeErrorTitle', 'Could not complete trip'),
                t('orderAlerts.completeErrorMessage', 'We could not close the trip on the server. No visible client changes will apply until the operation is confirmed.')
            );
        }
    };

    const finishCompletedFlow = () => {
        setCompletedOrder(null);
        setCompletedOrderId(null);   // liberar suscripción post-completado
        setDriverStatus('ONLINE');
        void fetchNewOrders();
    };

    const handleCancelTrip = async (reason: string) => {
        if (!activeOrder || !car) return;
        const cancelledId = activeOrder.id;
        try {
            // Cancelar orden y liberar coche en paralelo
            orderDiagnostics('order_status_transition', {
                orderId: cancelledId,
                fromStatus: activeOrder.status ?? driverStatus,
                toStatus: 'CANCELLED',
                source: 'handleCancelTrip',
            });

            await Promise.all([
                updateOrderData(
                    { id: cancelledId, status: 'CANCELLED' },
                    undefined,
                    { allowOfflineQueue: false }
                ),
                updateDriverCar({ id: car.id, orderID: null }, { allowOfflineQueue: false })
            ]);

            setActiveOrder(null);
            void exitDrivingMode();
            setDriverStatus('ONLINE');
            clearTravelInfo();

            // Limpiar caché de chat del viaje cancelado
            useChatStore.getState().clearChat(cancelledId);

            void fetchNewOrders();
        } catch (error) {
            void 0;
            Alert.alert(
                t('orderAlerts.cancelErrorTitle', 'Could not cancel trip'),
                t('orderAlerts.cancelErrorMessage', 'We could not update the cancellation on the server. The client will not see this change yet.')
            );
        }
    };

    // -- Suscripci�n: nuevas �rdenes --------------------------------------------
    useEffect(() => {
        if (!isOnline || !car || !!activeOrder || !isNetworkConnected) {
            orderDiagnostics('subscription_new_orders_not_started', {
                isOnline,
                hasCar: Boolean(car),
                activeOrderId: activeOrder?.id ?? null,
                isNetworkConnected,
            });
            return;
        }

        orderDiagnostics('subscription_new_orders_hook_start', {
            carId: car.id,
            vehicleTier: vehicleTier ?? null,
        });

        const unsub = subscribeToNewOrders(
            async (order) => {
                const loc = driverLocationRef.current;
                const distanceKm = loc
                    ? haversineDistanceKm(loc.latitude, loc.longitude, order.originLatitude, order.originLongitude)
                    : null;

                if (order.status !== 'PENDING') {
                    orderDiagnostics('subscription_order_ignored', {
                        orderId: order.id,
                        reason: 'not_pending',
                        status: order.status,
                        carId: order.carId ?? null,
                        distanceKm,
                    });
                    return;
                }

                if (!isCompatibleTier(order)) {
                    const driverService = normalizeServiceType(vehicleTier);
                    const orderService = normalizeServiceType(order.type);
                    orderDiagnostics('subscription_order_ignored', {
                        orderId: order.id,
                        reason: orderService ? 'filtered_by_service' : 'unknown_service_type',
                        orderType: order.type,
                        orderService,
                        vehicleTier,
                        driverService,
                        status: order.status,
                        carId: order.carId ?? null,
                        distanceKm,
                    });
                    return;
                }

                let orderToAdd = order;
                try {
                    const fresh = await getOrder(order.id);
                    if (!fresh) {
                        orderDiagnostics('subscription_order_ignored', {
                            orderId: order.id,
                            reason: 'revalidation_missing_order',
                        });
                        return;
                    }
                    if (fresh.status !== 'PENDING') {
                        orderDiagnostics('subscription_order_ignored', {
                            orderId: order.id,
                            reason: 'revalidation_not_pending',
                            status: fresh.status,
                            carId: fresh.carId ?? null,
                        });
                        return;
                    }
                    if (fresh.carId) {
                        orderDiagnostics('subscription_order_ignored', {
                            orderId: order.id,
                            reason: 'revalidation_has_carId',
                            status: fresh.status,
                            carId: fresh.carId,
                        });
                        return;
                    }
                    orderToAdd = fresh;
                } catch (error) {
                    orderDiagnostics('subscription_order_revalidation_error', {
                        orderId: order.id,
                        message: describeAppSyncError(error, 'No se pudo revalidar orden de subscription'),
                    });
                }

                if (orderToAdd.status !== 'PENDING' || orderToAdd.carId) {
                    orderDiagnostics('subscription_order_ignored', {
                        orderId: orderToAdd.id,
                        reason: orderToAdd.carId ? 'has_carId' : 'not_pending',
                        status: orderToAdd.status,
                        carId: orderToAdd.carId ?? null,
                    });
                    return;
                }

                const [enriched] = await enrichOrders([orderToAdd]);
                addOrderToQueue(enriched);
                orderDiagnostics('subscription_order_queued', {
                    orderId: enriched.id,
                    queue_total: useOrderStore.getState().ordersQueue.length,
                    distanceKm,
                });
            },
            (err) => orderDiagnostics('subscription_new_orders_hook_error', {
                message: describeAppSyncError(err, 'Subscription error'),
            }),
        );
        return unsub;
    }, [isOnline, car?.id, activeOrder?.id, addOrderToQueue, isWithinRadius, isCompatibleTier, isNetworkConnected, enrichOrders, vehicleTier]);

    // ── Suscripción: Limpieza de cola (órdenes canceladas o tomadas por otros) ──
    useEffect(() => {
        if (!isOnline || !isNetworkConnected) return;

        const unsub = subscribeToAllOrderUpdates(
            (updated) => {
                const currentQueue = useOrderStore.getState().ordersQueue;
                const isInQueue = currentQueue.some(o => o.id === updated.id);

                if (!isInQueue) return;

                if (updated.status !== 'PENDING') {
                    // La orden fue tomada por otro conductor o cancelada → limpiar cola
                    if (currentQueue.length <= 1) {
                        useOrderStore.getState().forceResetToOnline();
                    } else {
                        const current = useOrderStore.getState().ordersQueue;
                        setOrdersQueue(current.filter(o => o.id !== updated.id));
                    }
                } else {
                    // Sigue en PENDING pero sus datos cambiaron (ej. Lambda actualizó fareTotal).
                    // Actualizar el item en la cola para mostrar el precio correcto al conductor.
                    const current = useOrderStore.getState().ordersQueue;
                    setOrdersQueue(
                        current.map(o => o.id === updated.id ? { ...o, ...updated } : o)
                    );
                }
            },
            (err) => void 0,
        );
        return unsub;
    }, [isOnline, isNetworkConnected, setOrdersQueue]);

    // ── Suscripción: actualizaciones del viaje activo ─────────────────────────
    useEffect(() => {
        if (!activeOrder?.id || !isNetworkConnected) return;

        const unsub = subscribeToOrderUpdates(
            activeOrder.id,
            (updated) => {
                const currentActive = useOrderStore.getState().activeOrder;
                if (updated.status === 'CANCELLED') {
                    useOrderStore.getState().forceResetToOnline();
                    return;
                }

                if (isRegressiveOrderStatus(currentActive?.status, updated.status)) {
                    orderDiagnostics('order_status_transition_ignored', {
                        orderId: updated.id,
                        fromStatus: currentActive?.status ?? null,
                        toStatus: updated.status ?? null,
                        source: 'activeOrderSubscription',
                        reason: 'active_order_regressive_update_ignored',
                    });
                    return;
                }

                setActiveOrder(updated);
            },
            (err) => void 0,
        );
        return unsub;
    }, [activeOrder?.id, setActiveOrder, isNetworkConnected]);

    // ── Suscripción: calificación post-completado (providerRating) ────────────
    useEffect(() => {
        if (!completedOrderId || !isNetworkConnected) return;

        const unsub = subscribeToOrderUpdates(
            completedOrderId,
            (updated) => {
                // Si recibimos cualquier actualización (rating, comentario, etc)
                if (updated.providerRating != null || updated.providerComment != null) {
                    setCompletedOrder((prev) => prev ? { ...prev, ...updated } : updated);
                }
            },
            (err) => void 0,
        );
        return unsub;
    }, [completedOrderId, isNetworkConnected]);

    // ── Suscripción: actualizaciones del vehículo ─────────────────────────────
    useEffect(() => {
        if (!car?.id || !isNetworkConnected) return;

        const unsub = subscribeToCarUpdates(
            car.id,
            (updated) => {
                const currentStatus = useOrderStore.getState().driverStatus;

                setCar(updated);
                if (!activeOrder && updated.isActive !== undefined) {
                    const nextStatus = updated.isActive ? 'ONLINE' : 'OFFLINE';
                    // Solo actualizar si el estado es diferente para evitar parpadeos
                    if (currentStatus !== nextStatus) {
                        setDriverStatus(nextStatus);
                    }
                }
            },
            (err) => void 0,
        );
        return unsub;
    }, [car?.id, activeOrder, setCar, setDriverStatus, isNetworkConnected]);

    // ── Limpieza de temporizadores de cooldown al desmontar el hook ───────────
    useEffect(() => {
        return () => {
            Object.values(declineTimersRef.current).forEach(t => clearTimeout(t));
            declineTimersRef.current = {};
        };
    }, []);

    // ── Fetch inicial cuando el conductor se pone Online ──────────────────────
    useEffect(() => {
        if (!isOnline) return;
        orderDiagnostics('online_started', {
            driverStatus: useOrderStore.getState().driverStatus,
            activeOrderId: useOrderStore.getState().activeOrder?.id ?? null,
            isNetworkConnected,
        });
        fetchNewOrders();
    }, [isOnline, fetchNewOrders, isNetworkConnected]);

    // Polling de respaldo: si la suscripcion en tiempo real se retrasa, encontramos viajes en segundos.
    useEffect(() => {
        if (!isOnline || activeOrder || !isNetworkConnected) {
            orderDiagnostics('polling_not_started', {
                isOnline,
                activeOrderId: activeOrder?.id ?? null,
                isNetworkConnected,
            });
            return;
        }

        orderDiagnostics('polling_started', {
            intervalMs: ORDER_DISCOVERY_POLL_MS,
        });

        const interval = setInterval(() => {
            orderDiagnostics('poll_tick', {
                driverStatus: useOrderStore.getState().driverStatus,
                queue_total: useOrderStore.getState().ordersQueue.length,
            });
            void fetchNewOrders();
        }, ORDER_DISCOVERY_POLL_MS);

        return () => {
            orderDiagnostics('polling_stopped');
            clearInterval(interval);
        };
    }, [activeOrder, fetchNewOrders, isNetworkConnected, isOnline]);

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
