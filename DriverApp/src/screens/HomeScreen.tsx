import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GOOGLE_MAPS_API_KEY } from '../config/env';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Modal,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { PROVIDER_GOOGLE, Region } from 'react-native-maps';
import MapViewDirections from 'react-native-maps-directions';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import CancelTripModal from '../components/CancelTripModal';
import { PaymentSetupDialog } from '../components/PaymentSetupDialog';
import { NavigationAppDialog } from '../components/NavigationAppDialog';
import PassengerPreferencesCard from '../components/PassengerPreferencesCard';
import { HomeMenuSheet } from '../components/HomeMenuSheet';
import { RoutePointMarker } from '../components/HomeMap/RoutePointMarker';
import { UserLocationMarker } from '../components/HomeMap/UserLocationMarker';
import TripSummaryScreen from './TripSummaryScreen';
import RatingScreen from './RatingScreen';
import ChatScreen from './ChatScreen';
import { DriverStatus } from '../types';
import { useDriverLocation, DriverLocation, openLocationSettings } from '../hooks/useDriverLocation';
import { useActiveTrip } from '../hooks/useActiveTrip';
import { useDriverChatSync } from '../hooks/useDriverChatSync';
import { useDriverHomeMetrics } from '../hooks/useDriverHomeMetrics';
import { useDriverLocationReporter } from '../hooks/useDriverLocationReporter';
import { useOrderDiscovery } from '../hooks/useOrderDiscovery';
import { useTripActions } from '../hooks/useTripActions';
import { useTripRecovery } from '../hooks/useTripRecovery';
import { RouteMode, RoutePlan, useHomeRoutePlan } from '../hooks/useHomeRoutePlan';
import { useSOSAlert } from '../hooks/useSOSAlert';
import { APP_CONFIG } from '../config/appConfig';
import {
  formatDistanceMeters,
  getDirectionsLegMetrics,
  GoogleDirectionsResult,
  kilometersToMeters,
  normalizeDirectionsResult,
  RouteMetrics,
} from '../utils/distanceUtils';
import { L } from '../theme/layout';
import { useDriverStore } from '../store/useDriverStore';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import { useOrderStore } from '../store/useOrderStore';
import { useShallow } from 'zustand/react/shallow';

// Nuevos componentes de estado
import { HomeStateOffline } from '../components/home/HomeStateOffline';
import { HomeStateOnline } from '../components/home/HomeStateOnline';
import { HomeStateRequest } from '../components/home/HomeStateRequest';
import { HomeStateTrip } from '../components/home/HomeStateTrip';

type HomeUIState = 'OFFLINE' | 'ONLINE' | 'REQUEST' | 'TRIP';

type PreviewRouteMetrics = {
  orderId: string;
  routeKey: string;
  pickup: RouteMetrics;
  trip: RouteMetrics;
};

type ActiveRouteMetrics = {
  routeKey: string;
  metrics: RouteMetrics;
};

const translateInstruction = (text: string | undefined, t: (key: string) => string) => {
  if (!text) return '';
  const lower = text.toLowerCase();

  if (lower.includes('make a left turn') || lower.includes('turn left')) return t('home.nav.turnLeft');
  if (lower.includes('make a right turn') || lower.includes('turn right')) return t('home.nav.turnRight');
  if (lower.includes('head')) return t('home.nav.headToDestination');
  if (lower.includes('continue')) return t('home.nav.continueStraight');
  if (lower.includes('u-turn') || lower.includes('uturn')) return t('home.nav.uTurn');
  if (lower.includes('merge')) return t('home.nav.merge');
  if (lower.includes('roundabout')) return t('home.nav.roundabout');
  if (lower.includes('destination')) return t('home.nav.arrived');

  return text;
};

const OFFLINE_MAP_RECENTER_DELAY_MS = 1000;

const getInstructionIconName = (maneuver?: string) => {
  if (!maneuver) return 'arrow-up-outline';

  const value = maneuver.toLowerCase();
  if (value.includes('uturn') || value.includes('u-turn')) return 'refresh-outline';
  if (value.includes('left')) return 'arrow-redo-outline'; // Simplified for Ionicons
  if (value.includes('right')) return 'arrow-undo-outline'; // Simplified for Ionicons
  if (value.includes('roundabout')) return 'sync-outline';
  if (value.includes('merge')) return 'git-merge-outline';
  if (value.includes('fork')) return 'git-branch-outline';
  return 'arrow-up-outline';
};

const isPickupPhase = (status: DriverStatus) =>
  status === 'ACCEPTED' || status === 'PICKING_UP_CLIENT' || status === 'ARRIVED';

export default function HomeScreen({ onSwitchAccount, onOpenDrawer, onOpenWallet }: { onSwitchAccount: () => Promise<void> | void; onOpenDrawer?: () => void; onOpenWallet?: () => void }) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const { user, car, setCar, lastLocation } = useDriverStore(
    useShallow(state => ({
      user: state.driverAccount,
      car: state.car,
      setCar: state.setCar,
      lastLocation: state.lastLocation,
    }))
  );
  const isConnected = useOfflineQueueStore(state => state.isConnected);
  const { activeOrder, completedOrder, driverStatus, financiallyBlocked } = useOrderStore(
    useShallow(state => ({
      activeOrder: state.activeOrder,
      completedOrder: state.completedOrder,
      driverStatus: state.driverStatus,
      financiallyBlocked: state.financiallyBlocked,
    })),
  );
  const isOnline = driverStatus !== 'OFFLINE';
  const mapRef = useRef<MapView | null>(null);
  const bootstrapCarRef = useRef(car);
  bootstrapCarRef.current = car;
  const offlineRecenterTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewFittedOrderIdRef = useRef<string | null>(null);
  const lastNavigationSyncRef = useRef<number>(0);
  const currentRoutePlanKeyRef = useRef<string | null>(null);
  const routeLocationRefreshKeyRef = useRef<string | null>(null);
  // ── Sweep animation — ventana deslizante sobre coordenadas reales (iOS + Android) ──
  const {
    currentLocation,
    liveLocation,
    cachedLocation,
    hasFreshLocation,
    mockLocationDetected = false,
    hasLocationPermission,
    locationPermissionDenied,
    showLocationDisclosure,
    handleAcceptLocationDisclosure,
    handleDeclineLocationDisclosure,
    refreshCurrentLocation,
  } = useDriverLocation(car, setCar, mapRef as any, user?.userId, isOnline || Boolean(activeOrder));

  const [activeRouteMetricsState, setActiveRouteMetrics] = useState<ActiveRouteMetrics | null>(null);
  const [previewRouteMetricsState, setPreviewRouteMetrics] = useState<PreviewRouteMetrics | null>(null);
  const [loadingCar, setLoadingCar] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [isCancelModalVisible, setIsCancelModalVisible] = useState(false);
  const [chatOrderId, setChatOrderId] = useState<string | null>(null);
  const [showRatingScreen, setShowRatingScreen] = useState(false);
  const [navigationDestination, setNavigationDestination] = useState<{ latitude: number; longitude: number } | null>(null);
  // Order discovery and backend location reporting must only use a fresh GPS
  // reading. Route rendering may temporarily use the last known coordinate so
  // accepting an order never removes the route while Android obtains a new fix.
  const visibleLocation = liveLocation ?? cachedLocation ?? lastLocation;
  const clearRouteMetrics = useCallback(() => {
    setActiveRouteMetrics(null);
    setPreviewRouteMetrics(null);
  }, []);

  const recovery = useTripRecovery({ setCar, clearTravelInfo: clearRouteMetrics });
  const { bootstrapOpenOrders } = recovery;
  const reconcileAvailability = useCallback(async (signal: AbortSignal) => {
    const current = bootstrapCarRef.current;
    if (current) await bootstrapOpenOrders(current, signal, () => bootstrapCarRef.current);
  }, [bootstrapOpenOrders]);
  const discovery = useOrderDiscovery({
    enabled: isOnline,
    activeOrder,
    car,
    driverLocation: hasFreshLocation ? liveLocation : null,
    vehicleTier: user?.vehicleTier,
    onAvailabilityConflict: reconcileAvailability,
  });
  useActiveTrip({ car, setCar, clearTravelInfo: clearRouteMetrics });
  const actions = useTripActions({
    car,
    setCar,
    vehicleTier: user?.vehicleTier,
    clearTravelInfo: clearRouteMetrics,
    driverLocation: hasFreshLocation ? liveLocation : null,
    refreshDriverLocation: refreshCurrentLocation,
    refreshOffers: discovery.refreshOffers,
  });
  useDriverLocationReporter({
    enabled: isConnected && (isOnline || Boolean(activeOrder)),
    car,
    position: hasFreshLocation ? liveLocation : null,
  });
  useDriverHomeMetrics(car?.id, completedOrder?.updatedAt ?? completedOrder?.id);
  useDriverChatSync(activeOrder?.id, user?.userId);

  const { handleDecline, ordersQueue } = discovery;
  const {
    finishCompletedFlow,
    handleAccept,
    handleCancelTrip,
    isTogglingAvailability,
    markOrderArrived,
    markOrderCompleted,
    markOrderStarted,
    submitPassengerRating,
    toggleAvailability,
  } = actions;

  // ─── Cierre automático de modales si el viaje activo es cancelado externamente ───
  useEffect(() => {
    if (!activeOrder) {
      setNavigationDestination(null);
      setChatOrderId(prev => (prev && !prev.startsWith('support-') ? null : prev));
      setIsCancelModalVisible(false);
    }
  }, [activeOrder]);

  const { triggerSOS: handleTriggerSOS } = useSOSAlert({
    carId: car?.id ?? null,
    orderId: activeOrder?.id ?? null,
    location: currentLocation,
  });

  const showPopup = isOnline && !activeOrder && ordersQueue.length > 0;
  const nextOrder = ordersQueue[0];
  const previewOrder = nextOrder;
  const shouldShowPreview = showPopup;
  const {
    routeLifecycleKey,
    routePlan,
    previewOriginLocation,
    previewPickupLocation,
    previewDestinationLocation,
  } = useHomeRoutePlan({
    activeOrder,
    previewOrder,
    driverStatus,
    visibleLocation,
    shouldShowPreview,
    mapsEnabled: Boolean(GOOGLE_MAPS_API_KEY),
    pickupTitle: t('home.pickup'),
    destinationTitle: t('home.destination'),
  });

  // The location watcher can take a few seconds to emit after the map remounts
  // for a new order. Request one immediate fix as well; the last known location
  // keeps the route visible in the meantime.
  useEffect(() => {
    if (routeLifecycleKey === 'none' || !hasLocationPermission || locationPermissionDenied) {
      routeLocationRefreshKeyRef.current = null;
      return;
    }

    if (hasFreshLocation) {
      routeLocationRefreshKeyRef.current = null;
      return;
    }

    if (routeLocationRefreshKeyRef.current === routeLifecycleKey) return;
    routeLocationRefreshKeyRef.current = routeLifecycleKey;
    refreshCurrentLocation().catch(() => undefined);
  }, [
    hasFreshLocation,
    hasLocationPermission,
    locationPermissionDenied,
    refreshCurrentLocation,
    routeLifecycleKey,
  ]);
  const mapDirectionsLanguage = useMemo(() => {
    const lang = (i18n.resolvedLanguage || i18n.language || 'en').toLowerCase().replace('_', '-');
    return lang.split('-')[0] || 'en';
  }, [i18n.language, i18n.resolvedLanguage]);

  // Solo pasamos initialRegion al MapView cuando ya tenemos la ubicación GPS real o cacheada.
  // 1. Prioridad: lastLocation (Memoria persistente - Uber Style - Instantáneo)
  // 2. Fallback: visible live/cache location
  // 3. Fallback final: DEFAULT_REGION (Tepic) para evitar que el mapa arranque desde el espacio
  const initialMapLocation = cachedLocation || lastLocation || visibleLocation || APP_CONFIG.LOCATION.DEFAULT_REGION;
  const mapInitialRegion: Region = {
    latitude: initialMapLocation.latitude,
    longitude: initialMapLocation.longitude,
    latitudeDelta: 0.03,
    longitudeDelta: 0.03,
  };

  const uiState = useMemo<HomeUIState>(() => {
    if (activeOrder) return 'TRIP';
    if (showPopup) return 'REQUEST';
    if (isOnline) return 'ONLINE';
    return 'OFFLINE';
  }, [activeOrder, showPopup, isOnline]);

  // ─── Bootstrap: Sincronizar órdenes abiertas al entrar ────────────────────
  const carId = car?.id ?? null;
  useEffect(() => {
    if (!carId) {
      setLoadingCar(false);
      return;
    }

    const controller = new AbortController();
    let isCurrentBootstrap = true;
    (async () => {
      const resolvedCar = bootstrapCarRef.current;
      if (!resolvedCar || resolvedCar.id !== carId) return;

      setLoadingCar(true);
      try {
        await bootstrapOpenOrders(
          resolvedCar,
          controller.signal,
          () => bootstrapCarRef.current,
        );
      } finally {
        if (isCurrentBootstrap) setLoadingCar(false);
      }
    })().catch(() => undefined);

    return () => {
      isCurrentBootstrap = false;
      controller.abort();
    };
  }, [bootstrapOpenOrders, carId]);

  // Location permission is handled inside useDriverLocation hook

  const routePlanKey = routePlan?.key ?? null;
  // Bind metrics to the exact Directions request that produced them so a GPS
  // update or phase transition can never surface values from an older route.
  const activeRouteMetrics = activeRouteMetricsState?.routeKey === routePlanKey
    ? activeRouteMetricsState.metrics
    : null;
  const previewRouteMetrics = previewRouteMetricsState?.routeKey === routePlanKey
    ? previewRouteMetricsState
    : null;

  const popupMetrics = useMemo(() => {
    const order = ordersQueue[0];
    if (!order) return null;
    const metrics = previewRouteMetrics?.orderId === order.id ? previewRouteMetrics : null;
    const quotedTripMeters = typeof order.distance === 'number' && order.distance > 0
      ? kilometersToMeters(order.distance)
      : null;
    const pickupDistanceMeters = metrics?.pickup.remainingMeters ?? null;
    const tripDistanceMeters = quotedTripMeters ?? metrics?.trip.remainingMeters ?? null;
    const pickupEtaMinutes = metrics?.pickup.durationMinutes ?? null;
    const tripEtaMinutes = metrics?.trip.durationMinutes ?? null;
    const totalDistanceMeters = pickupDistanceMeters != null && tripDistanceMeters != null
      ? pickupDistanceMeters + tripDistanceMeters
      : null;
    const totalEtaMinutes = pickupEtaMinutes != null && tripEtaMinutes != null
      ? pickupEtaMinutes + tripEtaMinutes
      : null;

    return {
      order,
      pickupDistanceMeters,
      pickupEtaMinutes,
      tripDistanceMeters,
      tripEtaMinutes,
      totalDistanceMeters,
      totalEtaMinutes,
    };
  }, [ordersQueue, previewRouteMetrics]);

  useEffect(() => {
    if (!shouldShowPreview || !previewOrder) {
      previewFittedOrderIdRef.current = null;
      return;
    }

    if (!previewOriginLocation || !previewPickupLocation || !previewDestinationLocation) return;
    if (previewFittedOrderIdRef.current === previewOrder.id) return;

    mapRef.current?.fitToCoordinates(
      [
        previewOriginLocation,
        previewPickupLocation,
        previewDestinationLocation,
      ],
      {
        edgePadding: { top: 140, right: 60, bottom: 320, left: 60 },
        animated: true,
      },
    );

    previewFittedOrderIdRef.current = previewOrder.id;
  }, [
    shouldShowPreview,
    previewOrder,
    previewOriginLocation,
    previewPickupLocation,
    previewDestinationLocation,
  ]);

  useEffect(() => {
    lastNavigationSyncRef.current = 0;
    setActiveRouteMetrics(null);
    setPreviewRouteMetrics(null);
  }, [activeOrder?.id, driverStatus, previewOrder?.id, routePlan?.mode]);

  useLayoutEffect(() => {
    currentRoutePlanKeyRef.current = routePlanKey;
    if (!routePlanKey) {
      previewFittedOrderIdRef.current = null;
    }
  }, [routePlanKey]);

  const onDirectionReady = useCallback((result: GoogleDirectionsResult, mode: RouteMode, routeKey: string) => {
    if (routeKey !== currentRoutePlanKeyRef.current) return;
    const now = Date.now();
    if (mode !== 'preview' && now - lastNavigationSyncRef.current < 5000) {
      return;
    }
    if (mode === 'preview') {
      if (!previewOrder) return;
      setPreviewRouteMetrics({
        orderId: previewOrder.id,
        routeKey,
        pickup: getDirectionsLegMetrics(result, 0),
        trip: getDirectionsLegMetrics(result, 1),
      });
      return;
    }

    lastNavigationSyncRef.current = now;
    setActiveRouteMetrics({ routeKey, metrics: normalizeDirectionsResult(result) });
  }, [previewOrder]);

  const onDirectionsError = useCallback((mode: RouteMode, routeKey: string) => {
    if (routeKey !== currentRoutePlanKeyRef.current) return;
    if (mode === 'preview') {
      setPreviewRouteMetrics(null);
    } else {
      setActiveRouteMetrics(null);
    }
  }, []);

  const instructionTitle =
    (activeRouteMetrics?.instruction ? translateInstruction(activeRouteMetrics.instruction, t) : '') ||
    (driverStatus === 'STARTED' ? t('home.headToDestination') : t('home.headToPickup'));
  const remainingDistance = driverStatus === 'ARRIVED'
    ? t('trip.atPickup', 'At pickup point')
    : activeRouteMetrics?.remainingMeters != null
      ? formatDistanceMeters(activeRouteMetrics.remainingMeters)
      : t('trip.routeUpdating', 'Route updating...');
  const nextManeuverDistance = activeRouteMetrics?.nextManeuverMeters != null
    ? formatDistanceMeters(activeRouteMetrics.nextManeuverMeters)
    : null;
  const instructionIcon = getInstructionIconName(activeRouteMetrics?.maneuver ?? undefined);
  const isGoDisabled = isTogglingAvailability || loadingCar || mockLocationDetected;

  const showMockLocationWarning = useCallback(() => {
    Alert.alert(
      t('home.fakeLocationTitle', 'Ubicación simulada detectada'),
      t('home.fakeLocationMessage', 'Desactiva la aplicación de ubicación falsa y vuelve a activar el GPS para continuar.'),
    );
  }, [t]);

  const openMainMenu = useCallback(() => {
    if (onOpenDrawer) {
      onOpenDrawer();
    } else {
      setMenuVisible(true);
    }
  }, [onOpenDrawer]);

  const closeMainMenu = useCallback(() => {
    setMenuVisible(false);
  }, []);

  const handleSwitchAccountFromMenu = useCallback(async () => {
    closeMainMenu();
    try {
      await onSwitchAccount();
    } catch {
    }
  }, [closeMainMenu, onSwitchAccount]);

  const handleOpenCancelModal = useCallback(() => {
    closeMainMenu();
    if (!activeOrder) return;
    if (driverStatus === 'STARTED') {
      Alert.alert(
        'Viaje en curso',
        'Cuando el pasajero ya va contigo, el viaje no se puede cancelar desde esta pantalla. Si hay un incidente, contacta a soporte o usa el centro de seguridad.',
        [
          { text: 'Entendido', style: 'cancel' },
          {
            text: 'Abrir soporte',
            onPress: () => setChatOrderId(`support-${user?.userId}`),
          },
        ],
      );
      return;
    }
    setIsCancelModalVisible(true);
  }, [closeMainMenu, activeOrder, driverStatus, user?.userId]);

  const handleConfirmCancel = useCallback(async (reason: string) => {
    setIsCancelModalVisible(false);
    await handleCancelTrip(reason);
  }, [handleCancelTrip]);

  const centerMapOnLocation = useCallback((location: DriverLocation | { latitude: number; longitude: number }, duration = 500) => {
    mapRef.current?.animateToRegion({
      latitude: location.latitude,
      longitude: location.longitude,
      latitudeDelta: 0.01,
      longitudeDelta: 0.01,
    }, duration);
  }, []);

  const clearOfflineAutoCenter = useCallback(() => {
    if (offlineRecenterTimeoutRef.current) {
      clearTimeout(offlineRecenterTimeoutRef.current);
      offlineRecenterTimeoutRef.current = null;
    }
  }, []);

  const scheduleOfflineAutoCenter = useCallback(() => {
    if (uiState !== 'OFFLINE') return;

    clearOfflineAutoCenter();
    offlineRecenterTimeoutRef.current = setTimeout(async () => {
      offlineRecenterTimeoutRef.current = null;
      const knownLocation = currentLocation ?? cachedLocation ?? lastLocation ?? visibleLocation;

      if (knownLocation) {
        centerMapOnLocation(knownLocation, 650);
        return;
      }

      if (!hasLocationPermission || locationPermissionDenied) return;

      const freshLocation = await refreshCurrentLocation();
      if (freshLocation) {
        centerMapOnLocation(freshLocation, 650);
      }
    }, OFFLINE_MAP_RECENTER_DELAY_MS);
  }, [
    centerMapOnLocation,
    clearOfflineAutoCenter,
    currentLocation,
    cachedLocation,
    hasLocationPermission,
    lastLocation,
    locationPermissionDenied,
    refreshCurrentLocation,
    uiState,
    visibleLocation,
  ]);

  useEffect(() => {
    if (uiState !== 'OFFLINE') {
      clearOfflineAutoCenter();
    }
    return clearOfflineAutoCenter;
  }, [clearOfflineAutoCenter, uiState]);

  const handleCenterMap = useCallback(async () => {
    const immediateLocation = currentLocation ?? cachedLocation ?? lastLocation ?? visibleLocation;

    if (immediateLocation) {
      centerMapOnLocation(immediateLocation, 300);
    }

    if (!hasLocationPermission) {
      await handleAcceptLocationDisclosure();
      return;
    }

    const freshLocation = await refreshCurrentLocation();
    if (freshLocation) {
      centerMapOnLocation(freshLocation, 500);
      return;
    }

    if (!immediateLocation) {
      Alert.alert(
        'Ubicación no disponible',
        locationPermissionDenied
          ? 'Activa el permiso de ubicación en ajustes para centrar el mapa.'
          : 'No pudimos obtener tu ubicación actual. Revisa que el GPS esté activo e intenta de nuevo.',
        locationPermissionDenied
          ? [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Abrir ajustes', onPress: openLocationSettings },
          ]
          : [{ text: 'Entendido', style: 'cancel' }],
      );
    }
  }, [
    centerMapOnLocation,
    currentLocation,
    cachedLocation,
    handleAcceptLocationDisclosure,
    hasLocationPermission,
    lastLocation,
    locationPermissionDenied,
    refreshCurrentLocation,
    visibleLocation,
  ]);

  const handleNavigate = useCallback(() => {
    if (!activeOrder) return;
    const lat = isPickupPhase(driverStatus) ? activeOrder.originLatitude : activeOrder.destLatitude;
    const lng = isPickupPhase(driverStatus) ? activeOrder.originLongitude : activeOrder.destLongitude;
    setNavigationDestination({ latitude: lat, longitude: lng });
  }, [activeOrder, driverStatus]);

  if (showRatingScreen && completedOrder) {
    return (
      <RatingScreen
        riderName={completedOrder.passengerUsername || 'Usuario'}
        onSubmit={async (score, comment) => {
          // El backend valida que el conductor pertenezca al viaje completado.
          await submitPassengerRating(completedOrder.id, score, comment);
          setShowRatingScreen(false);
          finishCompletedFlow();
        }}
      />
    );
  }

  if (completedOrder && !showRatingScreen) {
    const startedAt = completedOrder.startedAt ? Date.parse(completedOrder.startedAt) : NaN;
    const completedAt = completedOrder.completedAt ? Date.parse(completedOrder.completedAt) : NaN;
    const durationMin = Number.isFinite(startedAt) && Number.isFinite(completedAt) && completedAt >= startedAt
      ? (completedAt - startedAt) / 60000
      : null;
    return (
      <TripSummaryScreen
        order={completedOrder}
        fareTotal={completedOrder.fareTotal ?? 0}
        quotedDistanceMeters={
          typeof completedOrder.distance === 'number' && completedOrder.distance > 0
            ? kilometersToMeters(completedOrder.distance)
            : null
        }
        durationMin={durationMin}
        onContinue={() => setShowRatingScreen(true)}
      />
    );
  }

  return (
    <GestureHandlerRootView style={styles.container}>
      <MapView
        key={`driver-map-${routeLifecycleKey}`}
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_GOOGLE}
        showsUserLocation={false}
        followsUserLocation={false}
        showsMyLocationButton={false}
        initialRegion={mapInitialRegion}
        zoomEnabled={true}
        scrollEnabled={true}
        pitchEnabled={true}
        rotateEnabled={true}
        zoomTapEnabled={true}
        onPanDrag={scheduleOfflineAutoCenter}
      >
        {/* ── Zonas de alta demanda (heatmap) ─────────────────────────────── */}
        {/* Zonas de demanda desactivadas por diseño */}

        <RouteLayer
          routePlan={routePlan}
          language={mapDirectionsLanguage}
          onDirectionsReady={onDirectionReady}
          onDirectionsError={onDirectionsError}
        />

        {visibleLocation && (
          <UserLocationMarker
            coordinate={{
              latitude: visibleLocation.latitude,
              longitude: visibleLocation.longitude,
            }}
          />
        )}
      </MapView>

      {activeOrder?.preferences?.length && driverStatus === 'PICKING_UP_CLIENT' ? (
        <PassengerPreferencesCard
          key={activeOrder.id}
          preferences={activeOrder.preferences}
          passengerName={activeOrder.passengerUsername ?? undefined}
        />
      ) : null}

      <View style={styles.overlay} pointerEvents="box-none">
        {/* Capa de oscurecimiento del mapa para el estado REQUEST */}
        {uiState === 'REQUEST' && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.4)' }]} pointerEvents="none" />
        )}

        {/* Pill de Estado Offline */}
        {!isConnected && uiState !== 'OFFLINE' && (
          <View style={[styles.offlinePill, { top: insets.top + 8 }]}>
            <Icon name="cloud-offline-outline" size={16} color="#FFFFFF" />
            <Text style={styles.offlinePillText}>
              {t('home.offlineModeBanner', 'Sin Conexión')}
            </Text>
          </View>
        )}

        {/* SCRUM-144: Pill de GPS Bloqueado/Denegado */}
        {(!hasLocationPermission || locationPermissionDenied) && (
          <TouchableOpacity
            style={[styles.gpsBlockedPill, { top: insets.top + 8 + (!isConnected && uiState !== 'OFFLINE' ? 44 : 0) }]}
            onPress={openLocationSettings}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="GPS desactivado o bloqueado. Presione aquí para abrir ajustes."
          >
            <Icon name="navigate-outline" size={16} color="#fbbf24" />
            <Text style={styles.gpsBlockedPillText}>
              {t('home.gpsBlockedBanner', 'GPS Bloqueado — Activar')}
            </Text>
          </TouchableOpacity>
        )}

        {mockLocationDetected && (
          <TouchableOpacity
            style={[styles.gpsBlockedPill, { top: insets.top + 8 + (!isConnected && uiState !== 'OFFLINE' ? 44 : 0) }]}
            onPress={showMockLocationWarning}
            activeOpacity={0.8}
            accessibilityRole="alert"
            accessibilityLabel={t('home.fakeLocationTitle', 'Ubicación simulada detectada')}
          >
            <Icon name="warning-outline" size={16} color="#fbbf24" />
            <Text style={styles.gpsBlockedPillText}>
              {t('home.fakeLocationBanner', 'Ubicación falsa bloqueada')}
            </Text>
          </TouchableOpacity>
        )}

        {/* Header persistente (Botón Menú) - Solo en ONLINE, en TRIP está integrado en el banner */}
        {uiState === 'ONLINE' && visibleLocation && (
          <TouchableOpacity
            style={[styles.locateButton, { top: insets.top + 12 }]}
            onPress={handleCenterMap}
            activeOpacity={0.88}
            hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
            accessibilityRole="button"
            accessibilityLabel={t('home.centerMyLocation', 'Centrar mapa en mi ubicación')}
          >
            <View style={styles.locateButtonIconWrap}>
              <Icon name="navigate" size={14} color="#111111" />
            </View>
            <Text style={styles.locateButtonText}>{t('home.myLocation', 'Mi ubicación')}</Text>
          </TouchableOpacity>
        )}

        {uiState === 'ONLINE' && (
          <View style={[styles.topRow, { top: insets.top + 12 }]}>
            <TouchableOpacity
              style={styles.circleButton}
              onPress={openMainMenu}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.7}
            >
              <Icon name="menu-outline" size={24} color="#0f172a" />
            </TouchableOpacity>
          </View>
        )}

        {/* Renderizado condicional basado en el estado (UI State Machine) */}
        {uiState === 'OFFLINE' && (
          <HomeStateOffline
            onConnect={mockLocationDetected ? showMockLocationWarning : toggleAvailability}
            onOpenMenu={onOpenDrawer}
            loading={isGoDisabled}
          />
        )}

        {uiState === 'ONLINE' && (
          <HomeStateOnline
            onDisconnect={toggleAvailability}
            loading={isTogglingAvailability}
            currentArea={user?.city}
            hasDiscoveryError={discovery.hasDiscoveryError}
            onOpenSupportChat={() => setChatOrderId(`support-${user?.userId}`)}
            onTriggerSOS={handleTriggerSOS}
          />
        )}

        {uiState === 'REQUEST' && popupMetrics && (
          <HomeStateRequest
            key={ordersQueue[0]?.id}
            order={ordersQueue[0]}
            pickupDistanceMeters={popupMetrics.pickupDistanceMeters}
            pickupEtaMinutes={popupMetrics.pickupEtaMinutes}
            tripDistanceMeters={popupMetrics.tripDistanceMeters}
            tripEtaMinutes={popupMetrics.tripEtaMinutes}
            totalDistanceMeters={popupMetrics.totalDistanceMeters}
            totalEtaMinutes={popupMetrics.totalEtaMinutes}
            onAccept={mockLocationDetected ? showMockLocationWarning : handleAccept}
            onDecline={handleDecline}
          />
        )}

        {uiState === 'TRIP' && activeOrder && (
          <HomeStateTrip
            order={activeOrder}
            status={driverStatus}
            instructionTitle={instructionTitle}
            remainingDistance={remainingDistance}
            nextManeuverDistance={nextManeuverDistance}
            isRouteUpdating={driverStatus !== 'ARRIVED' && activeRouteMetrics?.remainingMeters == null}
            instructionIcon={instructionIcon}
            onArrived={mockLocationDetected ? showMockLocationWarning : markOrderArrived}
            onStart={mockLocationDetected ? showMockLocationWarning : markOrderStarted}
            onComplete={mockLocationDetected ? showMockLocationWarning : markOrderCompleted}
            onContact={() => setChatOrderId(activeOrder.id)}
            onCancel={handleOpenCancelModal}
            onOpenMenu={openMainMenu}
            onNavigate={handleNavigate}
            onCenterMap={handleCenterMap}
            onOpenSupportChat={() => setChatOrderId(`support-${user?.userId}`)}
            onTriggerSOS={handleTriggerSOS}
          />
        )}
      </View>


      <HomeMenuSheet
        visible={menuVisible}
        styles={styles}
        hasActiveOrder={Boolean(activeOrder)}
        onClose={closeMainMenu}
        onSwitchAccount={handleSwitchAccountFromMenu}
        onCancelTripPress={handleOpenCancelModal}
      />
      <NavigationAppDialog destination={navigationDestination} onDismiss={() => setNavigationDestination(null)} />

      <PaymentSetupDialog
        visible={Boolean(actions.paymentSetupRequired)}
        onDismiss={actions.dismissPaymentSetup}
        onConfigure={() => {
          actions.dismissPaymentSetup();
          onOpenWallet?.();
        }}
      />

      <CancelTripModal
        visible={isCancelModalVisible}
        onConfirm={handleConfirmCancel}
        onDismiss={() => setIsCancelModalVisible(false)}
        phase={driverStatus === 'ARRIVED' ? 'atPickup' : 'beforePickup'}
      />

      <Modal visible={financiallyBlocked === true} transparent animationType="fade">
        <View style={styles.blockedOverlay}>
          <View style={styles.blockedCard}>
            <View style={styles.blockedIcon}>
              <Icon name="lock-closed-outline" size={30} color="#FFFFFF" />
            </View>
            <Text style={styles.blockedTitle}>Cuenta restringida</Text>
            <Text style={styles.blockedText}>
              Tu balance de comisiones en efectivo superó el límite permitido. Regulariza tu cuenta para volver a recibir viajes.
            </Text>
            <TouchableOpacity style={styles.blockedButton} activeOpacity={0.85} onPress={onOpenDrawer}>
              <Text style={styles.blockedButtonText}>Regularizar balance</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={chatOrderId !== null}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setChatOrderId(null)}
      >
        {chatOrderId && user && (
          <ChatScreen
            orderId={chatOrderId}
            driver={user}
            onClose={() => setChatOrderId(null)}
          />
        )}
      </Modal>

      {/* Prominent location disclosure shown before the Android permission prompt. */}
      <Modal
        visible={showLocationDisclosure}
        transparent
        animationType="fade"
      >
        <View style={styles.disclosureOverlay}>
          <View style={styles.disclosureCard}>
            <View style={styles.disclosureIconContainer}>
              <Icon name="location" size={30} color="#fbbf24" />
            </View>
            <Text style={styles.disclosureTitle}>{t('gpsModal.title', 'Activa tu ubicación')}</Text>
            <Text style={styles.disclosureText}>
              <Text style={{ fontWeight: '700', color: '#1c1c1e' }}>GO DELUXE</Text> {t('gpsModal.description', 'usa tu ubicación, incluso si la app está cerrada, para asignarte viajes, calcular rutas y ayudarte en una emergencia.')}
            </Text>
            <View style={styles.disclosureBtnRow}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('gpsModal.allowAccess', 'Activar ubicación')}
                style={[styles.disclosureBtn, styles.disclosureBtnAccept]}
                onPress={handleAcceptLocationDisclosure}
                activeOpacity={0.7}
              >
                <Text style={styles.disclosureBtnAcceptText}>{t('gpsModal.allowAccess', 'Activar ubicación')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('gpsModal.maybeLater', 'Ahora no')}
                style={[styles.disclosureBtn, styles.disclosureBtnDecline]}
                onPress={handleDeclineLocationDisclosure}
                activeOpacity={0.7}
              >
                <Text style={styles.disclosureBtnDeclineText}>{t('gpsModal.maybeLater', 'Ahora no')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </GestureHandlerRootView>
  );
}

function RouteLayer({
  routePlan,
  language,
  onDirectionsReady,
  onDirectionsError,
}: {
  routePlan: RoutePlan;
  language: string;
  onDirectionsReady: (result: GoogleDirectionsResult, mode: RouteMode, routeKey: string) => void;
  onDirectionsError: (mode: RouteMode, routeKey: string) => void;
}) {
  if (!routePlan) return null;

  return (
    <>
      <MapViewDirections
        key={`${routePlan.key}:halo`}
        origin={routePlan.origin}
        destination={routePlan.destination}
        waypoints={routePlan.waypoints}
        apikey={GOOGLE_MAPS_API_KEY}
        language={language}
        mode="DRIVING"
        precision="high"
        optimizeWaypoints={false}
        strokeWidth={10}
        strokeColor="rgba(17, 17, 17, 0.22)"
        lineCap="round"
        lineJoin="round"
        resetOnChange
      />

      <MapViewDirections
        key={`${routePlan.key}:main`}
        origin={routePlan.origin}
        destination={routePlan.destination}
        waypoints={routePlan.waypoints}
        apikey={GOOGLE_MAPS_API_KEY}
        language={language}
        mode="DRIVING"
        precision="high"
        optimizeWaypoints={false}
        strokeWidth={6}
        strokeColor="#111111"
        lineCap="round"
        lineJoin="round"
        resetOnChange
        onReady={(result) => onDirectionsReady(result as GoogleDirectionsResult, routePlan.mode, routePlan.key)}
        onError={() => onDirectionsError(routePlan.mode, routePlan.key)}
      />
      {routePlan.markers.map((marker) => (
        <RoutePointMarker
          key={`${routePlan.key}:${marker.kind}`}
          identifier={`go-deluxe-route-${routePlan.key}-${marker.kind}`}
          coordinate={marker.coordinate}
          kind={marker.kind}
          label={marker.label}
          title={marker.title}
        />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  blockedOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  blockedCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E5EA',
  },
  blockedIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FF3B30',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  blockedTitle: {
    color: '#1C1C1E',
    fontSize: 20,
    fontWeight: '900',
    marginBottom: 8,
  },
  blockedText: {
    color: '#3C3C43',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 18,
  },
  blockedButton: {
    width: '100%',
    backgroundColor: '#1C1C1E',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  blockedButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  disclosureOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    zIndex: 9999,
  },
  disclosureCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  disclosureIconContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(251, 191, 36, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  disclosureTitle: {
    color: '#1C1C1E',
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 8,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  disclosureText: {
    color: '#636366',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 22,
  },
  disclosureBtnRow: {
    flexDirection: 'column',
    width: '100%',
    gap: 12,
  },
  disclosureBtn: {
    width: '100%',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disclosureBtnDecline: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  disclosureBtnDeclineText: {
    color: '#64748B',
    fontSize: 14,
    fontWeight: '700',
  },
  disclosureBtnAccept: {
    backgroundColor: '#1C1C1E',
  },
  disclosureBtnAcceptText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  map: {
    flex: 1,
  },
  completeButton: {
    position: 'absolute',
    bottom: 90,
    left: 16,
    right: 16,
    backgroundColor: '#ff5722',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
  completeText: {
    color: '#fff',
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000',
  },
  loadingText: {
    marginTop: 12,
    color: '#fff',
    fontSize: 16,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  declineChip: {
    position: 'absolute',
    left: 16,
    zIndex: L.layer.float + 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#1C1C1E',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  declineChipText: {
    color: '#fff',
    ...T.label,
    fontSize: 11,
    letterSpacing: 0.3,
  },
  locateButton: {
    position: 'absolute',
    right: 16,
    zIndex: L.layer.float + 120,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 9,
    paddingVertical: 8,
    borderRadius: 24,
    backgroundColor: 'rgba(17,17,17,0.94)',
    borderWidth: 1,
    borderColor: 'rgba(255,216,77,0.35)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 10,
  },
  locateButtonIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  locateButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  topRow: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    zIndex: L.layer.float + 2,
  },
  circleButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
    zIndex: L.layer.float,
  },
  sessionBanner: {
    marginTop: 12,
    marginHorizontal: 16,
    borderRadius: 14,
    backgroundColor: 'rgba(28,28,30,0.92)',
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 10,
  },
  sessionBadge: {
    minWidth: 62,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionBadgeOnline: {
    backgroundColor: '#14532d',
  },
  sessionBadgeOffline: {
    backgroundColor: '#7f1d1d',
  },
  sessionBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  sessionName: {
    ...T.label,
    color: '#ffffff',
    flex: 1,
  },
  sessionEarnings: {
    ...T.label,
    color: '#22c55e',
  },
  pickupNavCard: {
    marginTop: 14,
    marginHorizontal: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
    zIndex: L.layer.content,
  },
  pickupNavTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  pickupNavTextWrap: {
    flex: 1,
  },
  pickupNavDistance: {
    color: C.textPrimary,
    ...T.h2,
    fontSize: 24,
    lineHeight: 28,
    marginBottom: 2,
  },
  pickupNavTitle: {
    color: C.textPrimary,
    ...T.body,
    fontWeight: '600',
  },
  pickupNavSubRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pickupNavSubtext: {
    color: C.textSecond,
    ...T.label,
    fontSize: 12,
  },
  cashPill: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F9F9F9',
    borderWidth: 1,
    borderColor: '#E5E5EA',
    minWidth: 104,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 24,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
  cashText: {
    color: '#22c55e',
    fontWeight: '800',
    fontSize: 28 / 2,
  },
  goFabWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: L.layer.float,
  },
  goFabGlow: {
    position: 'absolute',
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: '#1C1C1E',
  },
  goFab: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 14,
  },
  goFabPressable: {
    width: '100%',
    height: '100%',
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goFabText: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  bottomStatus: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: L.layer.content,
  },
  bottomStatusRaised: {
    bottom: 118,
  },
  floatingControlsLeft: {
    position: 'absolute',
    bottom: 140,
    left: 16,
    zIndex: 10,
  },

  hamburgerIcon: {
    fontSize: 24,
    color: C.textPrimary,
    marginTop: -2,
  },
  shieldFloatingButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  heatmapLegend: {
    position: 'absolute',
    bottom: 230,
    right: 14,
    backgroundColor: 'rgba(255,255,255,0.88)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 7,
    borderWidth: 1,
    borderColor: '#E5E5EA',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 10,
  },
  heatmapLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heatmapDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  heatmapLegendText: {
    color: '#636366',
    fontSize: 11,
    fontWeight: '600',
  },
  statusPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(248,250,252,0.98)',
    borderRadius: 24,
    paddingHorizontal: 8,
    paddingVertical: 6,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 8,
  },
  pickupProgressCard: {
    width: '90%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(248,250,252,0.98)',
    borderRadius: 24,
    paddingHorizontal: 8,
    paddingVertical: 6,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 8,
  },
  pickupProgressCenter: {
    flex: 1,
    alignItems: 'center',
  },
  pickupProgressMain: {
    color: '#1C1C1E',
    fontSize: 14,
    fontWeight: '800',
  },
  pickupProgressSub: {
    color: '#636366',
    fontSize: 11,
    marginTop: 2,
    fontWeight: '700',
  },
  completeRidePanel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#f8fafc',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
    elevation: 12,
  },
  completeRideTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  completeRideIconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e2e8f0',
  },
  completeRideRider: {
    color: '#111827',
    fontSize: 22,
    fontWeight: '700',
  },
  completeRideAction: {
    height: 48,
    borderRadius: 10,
    backgroundColor: '#1C1C1E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  completeRideActionDisabled: {
    backgroundColor: '#94a3b8',
  },
  completeRideActionText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  bottomIconButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusLabel: {
    color: '#1C1C1E',
    fontWeight: '700',
    fontSize: 16,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  menuOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    zIndex: 80,
  },
  menuBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(2, 6, 23, 0.52)',
  },
  menuSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -4 },
    elevation: 16,
  },
  menuHandle: {
    alignSelf: 'center',
    width: 42,
    height: 5,
    borderRadius: 999,
    backgroundColor: '#cbd5e1',
    marginBottom: 10,
  },
  menuTitle: {
    color: '#1C1C1E',
    fontSize: 22,
    fontWeight: '800',
  },
  menuSubtitle: {
    color: '#636366',
    fontSize: 13,
    fontWeight: '500',
    marginTop: 3,
    marginBottom: 14,
  },
  menuActionPrimary: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: '#1C1C1E',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  menuActionPrimaryText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
  },
  menuActionSecondary: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    backgroundColor: '#f8fafc',
  },
  menuActionSecondaryText: {
    color: '#334155',
    fontSize: 14,
    fontWeight: '700',
  },
  offlinePill: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.95)', // Red-500
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
    zIndex: L.layer.float + 100,
  },
  offlinePillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  gpsBlockedPill: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: '#1C1C1E',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
    zIndex: L.layer.float + 100,
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.3)',
  },
  gpsBlockedPillText: {
    color: '#fbbf24',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
  },

});
