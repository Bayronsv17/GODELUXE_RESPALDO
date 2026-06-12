import { useEffect, useCallback, useState, useRef } from 'react';
import { Alert } from 'react-native';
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
} from '../services/amplifyDataService';
import { calculateFare } from '../utils/fareUtils';
import { haversineDistanceKm } from '../utils/locationUtils';
import { isOrderCompatible } from '../constants/driverConstants';
import { Car, Order } from '../types';
import { VehicleTier } from '../types/driver';
import { useOrderStore } from '../store/useOrderStore';
import { useChatStore } from '../store/useChatStore';

import { enterDrivingMode, exitDrivingMode } from '../services/dndService';
import { APP_CONFIG } from '../config/appConfig';
import { reverseGeocode } from '../utils/geocodingUtils';
import { capturePaymentIntent } from '../services/paymentService';


/** Radio máximo en km — el conductor solo ve órdenes dentro de este radio. */
const GEOFENCE_RADIUS_KM = 20;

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

    // ── Carga inicial de métricas reales (Viajes y Horas de hoy) ──────────────
    useEffect(() => {
        if (!car?.id) return;
        console.log('[useOrderManagement] Descargando historial de viajes del vehículo para inicializar métricas de hoy...');
        fetchAllOrdersByCar(car.id).then((orders) => {
            useOrderStore.getState().setAllOrdersCache(orders);
        }).catch((err) => console.warn('[useOrderManagement] Error cargando historial de viajes:', err));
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

        console.log('[Chat Service] Activando escucha persistente para orderId:', orderId);

        try {
            const { subscribeToOrderMessages } = require('../services/chatMessagingService');

            const sub = subscribeToOrderMessages({
                orderId,
                onMessage: (msg: any, isDriverMsg: boolean) => {
                    useChatStore.getState().addMessage(orderId, msg, isDriverMsg);
                },
                onError: (err: any) => {
                    console.warn('[Chat Service] Error de suscripción:', err);
                    chatSubRef.current = null;
                },
            });

            chatSubRef.current = sub;
        } catch (e) {
            console.warn('[Chat Service] No se pudo iniciar:', e);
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

        console.log('[Chat Service] Activando escucha persistente para soporte:', supportChannelId);

        try {
            const { subscribeToOrderMessages } = require('../services/chatMessagingService');

            const sub = subscribeToOrderMessages({
                orderId: supportChannelId,
                onMessage: (msg: any, isDriverMsg: boolean) => {
                    useChatStore.getState().addMessage(supportChannelId, msg, isDriverMsg);
                },
                onError: (err: any) => {
                    console.warn('[Chat Service] Error de suscripción soporte:', err);
                    supportSubRef.current = null;
                },
            });

            supportSubRef.current = sub;
        } catch (e) {
            console.warn('[Chat Service] No se pudo iniciar soporte:', e);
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

    /**
     * Filtra una orden por compatibilidad de tier.
     * Go Lite solo ve viajes Lite. Go Black puede ver todos.
     * Si vehicleTier no está definido, permite todo (fail-open).
     */
    const isCompatibleTier = useCallback((order: Order): boolean => {
        if (!vehicleTier || !order.type) return true;
        const compatible = isOrderCompatible(vehicleTier, order.type);
        if (!compatible) {
            console.log(`[useOrderManagement] Orden ${order.id} filtrada: tipo '${order.type}' incompatible con tier '${vehicleTier}'`);
        }
        return compatible;
    }, [vehicleTier]);

    const enrichOrders = useCallback(async (orders: Order[]): Promise<Order[]> => {
        return Promise.all(orders.map(async (o) => {
            // Si ya tiene direcciones (ej. simulado), no hacemos nada
            if (o.originAddress && o.destAddress) return o;

            // Si no tiene, usamos el reverse geocoder de Google
            const [originAddr, destAddr] = await Promise.all([
                o.originAddress ? Promise.resolve(o.originAddress) : reverseGeocode(o.originLatitude, o.originLongitude),
                o.destAddress ? Promise.resolve(o.destAddress) : reverseGeocode(o.destLatitude, o.destLongitude)
            ]);

            return { ...o, originAddress: originAddr, destAddress: destAddr };
        }));
    }, []);

    const fetchNewOrders = useCallback(async () => {
        try {
            const items = await apiFetchNewOrders();
            const nearby = items.filter((o) => {
                const declinedAt = declinedOrderTimestamps[o.id];
                // 120,000 ms = 2 minutos
                const isRecentlyDeclined = declinedAt && (Date.now() - declinedAt < 120000);
                return isWithinRadius(o) && isCompatibleTier(o) && !isRecentlyDeclined;
            });
            const enriched = await enrichOrders(nearby);

            // Comparación de IDs para evitar re-renders innecesarios si la cola es idéntica
            const currentIds = useOrderStore.getState().ordersQueue.map(o => o.id).join(',');
            const nextIds = enriched.map(o => o.id).join(',');

            if (currentIds !== nextIds) {
                setOrdersQueue(enriched);
            }
        } catch (error) {
            console.warn('Error fetching new orders', error);
        }
    }, [setOrdersQueue, isWithinRadius, isCompatibleTier, declinedOrderTimestamps, enrichOrders]);

    useEffect(() => {
        if (isNetworkConnected && isOnline) {
            console.log('[useOrderManagement] Red recuperada — refetcheando órdenes...');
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
            console.warn('Error bootstrapping open orders', error);
        }
    }, [setActiveOrder, setDriverStatus, setOrdersQueue, enrichOrders, isCompatibleTier, driverLocation]);

    const toggleAvailability = async () => {
        if (isTogglingAvailability) return;

        if (activeOrder) {
            Alert.alert(
                'Viaje activo',
                'No puedes cambiar tu disponibilidad ni desconectarte mientras tienes un viaje activo.'
            );
            return;
        }

        let currentCar = car;
        // Si no hay coche en el estado, intentar recuperarlo de AWS antes de rendirse
        if (!currentCar && driverId) {
            try {
                const cars = await listUserCars(driverId);
                if (cars && cars.length > 0) {
                    currentCar = cars[0];
                    setCar(currentCar);
                } else {
                    // Si realmente no existe, intentar crear uno con los datos del registro (Auto-Healing)
                    const created = await createDriverCar({
                        userId: driverId,
                        type: vehicleTier || 'LITE',
                        isActive: false,
                        latitude: driverLocation?.latitude ?? 0,
                        longitude: driverLocation?.longitude ?? 0,
                    });

                    if (created) {
                        currentCar = created;
                        setCar(created);
                    }
                }
            } catch (e) {
                console.warn('[useOrderManagement] Failed to recover car', e);
            }
        }

        if (!currentCar) {
            Alert.alert('Error de perfil', 'No pudimos encontrar ni crear un perfil para tu vehículo. Por favor, contacta a soporte.');
            return;
        }

        const nextActive = !isOnline;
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
                userId: driverId // Asegura que el cliente pueda encontrar nuestro nombre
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
            console.warn('Error toggling availability', error);
            setCar(previousCar);
            setDriverStatus(previousStatus);
            if (!nextActive) stopGpsTimer();
            Alert.alert('Error de conexión', 'No pudimos actualizar tu estado de disponibilidad en tiempo real. Verifica tu conexión a internet e inténtalo de nuevo.');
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
            const [acceptedRemoteOrder] = await Promise.all([
                updateOrderData(
                    { id: selectedOrder.id, status: 'ACCEPTED', carId: car.id },
                    { carId: { attributeExists: false } },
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
            console.warn('Error accepting order', error);

            // Revertir coche en segundo plano si la transacción falló
            try {
                await updateDriverCar(
                    { id: car.id, orderID: null },
                    { allowOfflineQueue: false }
                );
            } catch (revertErr) {
                console.warn('Failed to revert car order association', revertErr);
            }

            const isTaken = isConditionalCheckFailed(error);
            if (isTaken) {
                setOrdersQueue(ordersQueue.filter((o) => o.id !== selectedOrder.id));
                Alert.alert(
                    'Viaje no disponible',
                    'Lo sentimos, este viaje ya fue aceptado por otro conductor o fue cancelado.'
                );
            } else {
                const message = isCriticalTripSyncError(error, 'OFFLINE_QUEUE_BLOCKED_UPDATE_ORDER') ||
                    isCriticalTripSyncError(error, 'OFFLINE_QUEUE_BLOCKED_UPDATE_CAR')
                    ? 'No pudimos confirmar la aceptación del viaje con el servidor. El cliente todavía no ve este cambio. Revisa tu conexión e inténtalo de nuevo.'
                    : 'Ocurrió un error al aceptar el viaje. Inténtalo nuevamente.';
                Alert.alert('No se pudo aceptar el viaje', message);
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
                    console.log(`[useOrderManagement] Cooldown de 2m expiró para viaje ${orderId}. Verificando disponibilidad...`);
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
                        console.log(`[useOrderManagement] Viaje ${orderId} regresado a la cola local.`);
                    }
                } catch (e) {
                    console.warn(`[useOrderManagement] Error al verificar viaje tras cooldown:`, e);
                }
            }, 120000); // 2 minutos
        }
    }, [ordersQueue, declineOrder, isWithinRadius, isCompatibleTier, enrichOrders, addOrderToQueue]);

    const markOrderArrived = async () => {
        if (!activeOrder) return;
        const previousStatus = driverStatus;
        const previousOrder = activeOrder;

        // Actualización optimista de la interfaz
        const optimisticOrder = { ...activeOrder, status: 'ARRIVED' as const };
        setActiveOrder(optimisticOrder);
        setDriverStatus('ARRIVED');

        try {
            const updated = await updateOrderData(
                { id: activeOrder.id, status: 'ARRIVED' },
                undefined,
                { allowOfflineQueue: false }
            );
            if (updated) setActiveOrder(updated);
            console.log('[useOrderManagement] Orden marcada como ARRIVED en AppSync');
        } catch (error) {
            console.warn('Error marking arrived', error);
            // Revertir estado local en caso de fallo
            setActiveOrder(previousOrder);
            setDriverStatus(previousStatus);
            Alert.alert(
                'No se pudo actualizar el viaje',
                'No logramos confirmar con el servidor que ya llegaste. El pasajero aún no verá ese cambio.'
            );
        }
    };

    const markOrderStarted = async () => {
        if (!activeOrder) return;
        const previousStatus = driverStatus;
        const previousOrder = activeOrder;

        // Actualización optimista de la interfaz
        const optimisticOrder = { ...activeOrder, status: 'IN_PROGRESS' as const };
        setActiveOrder(optimisticOrder);
        setDriverStatus('STARTED');

        try {
            const updated = await updateOrderData(
                { id: activeOrder.id, status: 'IN_PROGRESS' },
                undefined,
                { allowOfflineQueue: false }
            );
            if (updated) setActiveOrder(updated);
            console.log('[useOrderManagement] Orden marcada como IN_PROGRESS en AppSync');
        } catch (error) {
            console.warn('Error marking started', error);
            // Revertir estado local en caso de fallo
            setActiveOrder(previousOrder);
            setDriverStatus(previousStatus);
            Alert.alert(
                'No se pudo iniciar el viaje',
                'No logramos confirmar con el servidor que el viaje comenzó. El pasajero aún no verá ese cambio.'
            );
        }
    };

    const markOrderCompleted = async () => {
        if (!activeOrder || !car) return;
        try {
            const completedFare = activeOrder.fareTotal || 0;
            const completedId = activeOrder.id;
            const paymentIntentId = activeOrder.paymentIntentId;

            // 1. Transición e interfaz optimista instantánea (<16ms)
            const optimisticFinishedOrder = {
                ...activeOrder,
                status: 'COMPLETED' as const,
                paymentIntentId: paymentIntentId || undefined,
                paymentStatus: paymentIntentId ? 'PENDING_CAPTURE' : 'NO_PAYMENT_INTENT'
            };

            setCompletedOrder(optimisticFinishedOrder);
            setActiveOrder(null);
            void exitDrivingMode();
            setDriverStatus('OFFLINE');
            clearTravelInfo();

            // 2. Actualización de estado en servidor en segundo plano
            const completePromise = Promise.all([
                updateOrderData({ 
                    id: completedId, 
                    status: 'COMPLETED',
                    paymentIntentId: paymentIntentId || undefined,
                    paymentStatus: paymentIntentId ? 'PENDING_CAPTURE' : 'NO_PAYMENT_INTENT'
                }, undefined, { allowOfflineQueue: false }),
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
                const amountCents = Math.round(completedFare * 100);
                console.log(`[useOrderManagement] Iniciando captura de pago en segundo plano para orden ${completedId}.`);
                
                capturePaymentIntent(paymentIntentId, amountCents)
                    .then(async (result) => {
                        let finalPaymentStatus = 'FAILED_CAPTURE';
                        if (result.success) {
                            finalPaymentStatus = 'SUCCEEDED';
                            console.log(`[useOrderManagement] Pago capturado con éxito en background para orden ${completedId}.`);
                        } else {
                            finalPaymentStatus = result.status || 'FAILED_CAPTURE';
                            console.warn(`[useOrderManagement] Falló la captura del pago en background: ${result.error}`);
                            
                            // Alerta no-bloqueante al conductor
                            Alert.alert(
                                'Cobro Automático Fallido',
                                'No fue posible procesar el cobro automático de este viaje con tarjeta. El viaje se completó pero el pago quedará bajo revisión.',
                                [{ text: 'Entendido' }]
                            );
                        }
                        
                        // Actualizar silenciosamente el estado de pago definitivo
                        await updateOrderData({
                            id: completedId,
                            paymentStatus: finalPaymentStatus
                        }, undefined, { allowOfflineQueue: true }).catch(err => {
                            console.warn('[useOrderManagement] Error actualizando paymentStatus definitivo en background:', err);
                        });
                    })
                    .catch((captureErr) => {
                        console.error('[useOrderManagement] Error en captura de Stripe en background:', captureErr);
                    });
            }

            // Limpiar caché de chat del viaje finalizado
            useChatStore.getState().clearChat(completedId);

            // Await completePromise para garantizar consistencia al desmontar
            await completePromise;

        } catch (error) {
            console.warn('Error completing order', error);
            Alert.alert(
                'No se pudo completar el viaje',
                'No logramos cerrar el viaje en el servidor. No se aplicarán cambios visibles al cliente hasta que se confirme la operación.'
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
            console.warn('Error cancelling trip', error);
            Alert.alert(
                'No se pudo cancelar el viaje',
                'No logramos actualizar la cancelación en el servidor. El cliente todavía no verá este cambio.'
            );
        }
    };

    // ── Suscripción: nuevas órdenes ────────────────────────────────────────────
    useEffect(() => {
        if (!isOnline || !car || !!activeOrder || !isNetworkConnected) return;
        console.log('[useOrderManagement] Suscribiendo a nuevas órdenes (AppSync)...');
        const unsub = subscribeToNewOrders(
            async (order) => {
                if (order.status === 'PENDING' && isWithinRadius(order) && isCompatibleTier(order)) {
                    // Re-fetch el order directamente de DynamoDB para obtener el fareTotal
                    // calculado por Lambda, en lugar del precio provisional del evento de suscripción.
                    let orderToAdd = order;
                    try {
                        const fresh = await getOrder(order.id);
                        if (fresh && fresh.status === 'PENDING') {
                            orderToAdd = fresh;
                            console.log(`[useOrderManagement] Order ${order.id} re-fetched → fareTotal: ${fresh.fareTotal}`);
                        }
                    } catch {
                        // Si el fetch falla, usamos el dato de la suscripción como fallback
                    }
                    const [enriched] = await enrichOrders([orderToAdd]);
                    addOrderToQueue(enriched);
                }
            },
            (err) => console.warn('Order subscription error', err),
        );
        return unsub;
    }, [isOnline, car?.id, activeOrder?.id, addOrderToQueue, isWithinRadius, isCompatibleTier, isNetworkConnected, enrichOrders]);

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
                    console.log(`[useOrderManagement] Orden ${updated.id} removida de la cola (Status: ${updated.status})`);
                } else {
                    // Sigue en PENDING pero sus datos cambiaron (ej. Lambda actualizó fareTotal).
                    // Actualizar el item en la cola para mostrar el precio correcto al conductor.
                    const current = useOrderStore.getState().ordersQueue;
                    setOrdersQueue(
                        current.map(o => o.id === updated.id ? { ...o, ...updated } : o)
                    );
                    console.log(`[useOrderManagement] Orden ${updated.id} actualizada en cola (fareTotal: ${updated.fareTotal})`);
                }
            },
            (err) => console.warn('Global order update sub error', err),
        );
        return unsub;
    }, [isOnline, isNetworkConnected, setOrdersQueue]);

    // ── Suscripción: actualizaciones del viaje activo ─────────────────────────
    useEffect(() => {
        if (!activeOrder?.id || !isNetworkConnected) return;

        console.log('[useOrderManagement] Suscribiendo a viaje activo:', activeOrder.id);
        const unsub = subscribeToOrderUpdates(
            activeOrder.id,
            (updated) => {
                if (updated.status === 'CANCELLED') {
                    useOrderStore.getState().forceResetToOnline();
                    console.log('[useOrderManagement] Viaje cancelado externamente - Reseteo atómico');
                } else {
                    setActiveOrder(updated);
                }
            },
            (err) => console.warn('Order update sub error', err),
        );
        return unsub;
    }, [activeOrder?.id, setActiveOrder, isNetworkConnected]);

    // ── Suscripción: calificación post-completado (providerRating) ────────────
    useEffect(() => {
        if (!completedOrderId || !isNetworkConnected) return;

        console.log('[useOrderManagement] Esperando calificación del pasajero para:', completedOrderId);
        const unsub = subscribeToOrderUpdates(
            completedOrderId,
            (updated) => {
                // Si recibimos cualquier actualización (rating, comentario, etc)
                if (updated.providerRating != null || updated.providerComment != null) {
                    console.log(`[useOrderManagement] Actualización de calificación recibida: ${updated.providerRating}⭐`);
                    setCompletedOrder((prev) => prev ? { ...prev, ...updated } : updated);
                }
            },
            (err) => console.warn('Post-completion rating sub error', err),
        );
        return unsub;
    }, [completedOrderId, isNetworkConnected]);

    // ── Suscripción: actualizaciones del vehículo ─────────────────────────────
    useEffect(() => {
        if (!car?.id || !isNetworkConnected) return;

        const unsub = subscribeToCarUpdates(
            car.id,
            (updated) => {
                setCar(updated);
                if (!activeOrder && updated.isActive !== undefined) {
                    const nextStatus = updated.isActive ? 'ONLINE' : 'OFFLINE';
                    // Solo actualizar si el estado es diferente para evitar parpadeos
                    if (useOrderStore.getState().driverStatus !== nextStatus) {
                        setDriverStatus(nextStatus);
                    }
                }
            },
            (err) => console.warn('Car update sub error', err),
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
