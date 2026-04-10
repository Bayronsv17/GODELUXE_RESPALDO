import React, { useCallback, useEffect, useMemo, useRef, useState, memo } from 'react';
import { GOOGLE_MAPS_API_KEY } from '@env';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  PermissionsAndroid,
  Platform,
  Animated,
  Easing,
  Alert,
  Linking,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import MapView, { Marker, Polygon, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import MapViewDirections from 'react-native-maps-directions';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';
import { client } from '../services/amplifyConfig';
import { getOrderById, listCarsByUser, listNewOrders, listUnfulfilledOrders } from '../graphql/queries';
import { createCar, updateCar, updateOrder } from '../graphql/mutations';
import { calculateFare, BASE_FARE, RATE_PER_KM } from '../utils/fareUtils';
import NewOrderPopup from '../components/NewOrderPopup';
import CancelTripModal from '../components/CancelTripModal';
import PassengerPreferencesCard from '../components/PassengerPreferencesCard';
import { HomeMenuSheet } from '../components/HomeMenuSheet';
import TripSummaryScreen from './TripSummaryScreen';
import RatingScreen from './RatingScreen';
import { Car, DriverAccount, DriverStatus, Order } from '../types';
import { haversineDistanceKm, EARTH_RADIUS_KM } from '../utils/locationUtils';
import { useDriverLocation, DriverLocation } from '../hooks/useDriverLocation';
import { useOrderManagement } from '../hooks/useOrderManagement';
import { APP_CONFIG } from '../config/appConfig';
import { getDemandZones, DemandZone, DEMAND_COLORS } from '../utils/demandZonesService';

interface Props {
  user?: DriverAccount;
  onSwitchAccount: () => Promise<void> | void;
}

type TravelInfo = {
  distance?: number;
  duration?: number;
};

type NavigationInstruction = {
  distanceText?: string;
  instructionText?: string;
  maneuver?: string;
  distanceMeters?: number;
};

const sanitizeInstructionText = (raw?: string) => {
  if (!raw) return '';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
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

const formatStepDistance = (meters?: number, fallbackText?: string) => {
  if (typeof meters !== 'number' || Number.isNaN(meters)) {
    return fallbackText || '--';
  }

  if (meters < 1000) {
    return `${Math.max(1, Math.round(meters))} m`;
  }

  const km = meters / 1000;
  if (km >= 10) return `${Math.round(km)} km`;
  return `${km.toFixed(1)} km`;
};

const formatCurrency = (value: number) => `$${value.toFixed(2)}`;

const getInstructionIconName = (maneuver?: string) => {
  if (!maneuver) return 'arrow-up';

  const value = maneuver.toLowerCase();
  if (value.includes('uturn') || value.includes('u-turn')) return 'backup-restore';
  if (value.includes('left')) return 'arrow-top-left';
  if (value.includes('right')) return 'arrow-top-right';
  if (value.includes('roundabout')) return 'rotate-right';
  if (value.includes('merge')) return 'source-merge';
  if (value.includes('fork')) return 'source-fork';
  return 'arrow-up';
};

/**
 * Driver Marker memoizado para evitar ghosting en Android.
 * tracksViewChanges={false} es clave para el rendimiento.
 */
const DriverCarMarker = memo(({ latitude, longitude, heading }: { latitude: number, longitude: number, heading?: number }) => (
  <Marker
    coordinate={{ latitude, longitude }}
    anchor={{ x: 0.5, y: 0.5 }}
    flat
    rotation={heading ?? 0}
    tracksViewChanges={false}
  >
    <View style={localStyles.driverCarMarker}>
      <Icon name="car" size={18} color="#ffffff" />
    </View>
  </Marker>
), (prev, next) => (
  prev.latitude === next.latitude && 
  prev.longitude === next.longitude && 
  prev.heading === next.heading
));

const localStyles = StyleSheet.create({
  driverCarMarker: {
    backgroundColor: '#1d4ed8',
    padding: 6,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#ffffff',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 5,
  },
});


import { useDriverStore } from '../store/useDriverStore';

export default function HomeScreen({ onSwitchAccount, onOpenDrawer }: { onSwitchAccount: () => Promise<void> | void; onOpenDrawer?: () => void }) {
  const { t, i18n } = useTranslation();
  const { driverAccount: user } = useDriverStore();
  const mapRef = useRef<MapView | null>(null);
  const goPowerAnim = useRef(new Animated.Value(0)).current;
  const previewFittedOrderIdRef = useRef<string | null>(null);
  const lastNavigationSyncRef = useRef<number>(0);
  const isTogglingRef = useRef(false);
  const [car, setCar] = useState<Car | null>(null);

  const { currentLocation, hasLocationPermission, handleUserLocationChange } = useDriverLocation(car, setCar, mapRef as any);

  const [travelInfo, setTravelInfo] = useState<TravelInfo>({});
  const [navigationInstruction, setNavigationInstruction] = useState<NavigationInstruction>({});
  const [loadingCar, setLoadingCar] = useState(true);
  const [menuVisible, setMenuVisible] = useState(false);
  const [isCancelModalVisible, setIsCancelModalVisible] = useState(false);
  const [showRatingScreen, setShowRatingScreen] = useState(false);
  const earningsMultiplier = user?.earningsMultiplier ?? 1;

  // ─── Demand zones (heatmap) ────────────────────────────────────────────────
  const [demandZones, setDemandZones] = useState<DemandZone[]>([]);
  // Muestra preferencias del pasajero al aceptar el viaje
  const [showPreferences, setShowPreferences] = useState(false);

  const {
    driverStatus,
    setDriverStatus,
    ordersQueue,
    isOnline,
    activeOrder,
    totalEarnings,
    isTogglingAvailability,
    bootstrapOpenOrders,
    toggleAvailability,
    handleAccept,
    handleDecline,
    markOrderStarted,
    markOrderCompleted,
    completedOrder,
    finishCompletedFlow,
    handleCancelTrip,
  } = useOrderManagement({
    car,
    setCar,
    earningsMultiplier,
    travelInfoDistance: travelInfo.distance,
    clearTravelInfo: () => setTravelInfo({}),
    driverLocation: currentLocation ?? null,
  });

  const showPopup = isOnline && !activeOrder && ordersQueue.length > 0;
  const nextOrder = ordersQueue[0];
  const previewOrder = nextOrder;
  const effectiveCurrentLocation = currentLocation ?? (APP_CONFIG.DEVELOPMENT.USE_STATIC_DRIVER_FALLBACK ? APP_CONFIG.DEVELOPMENT.STATIC_DRIVER_LOCATION : null);
  const shouldShowPreview = showPopup;
  const mapDirectionsLanguage = useMemo(() => {
    const lang = (i18n.resolvedLanguage || i18n.language || 'en').toLowerCase().replace('_', '-');
    return lang.split('-')[0] || 'en';
  }, [i18n.language, i18n.resolvedLanguage]);

  const popupMetrics = useMemo(() => {
    if (!ordersQueue.length) return null;
    const order = ordersQueue[0];
    let dist = 0;
    if (effectiveCurrentLocation && order.originLat && order.originLng) {
      dist = haversineDistanceKm(
        effectiveCurrentLocation.latitude,
        effectiveCurrentLocation.longitude,
        order.originLat,
        order.originLng,
      );
    }
    const eta = Math.ceil((dist / APP_CONFIG.LOCATION.AVG_DRIVE_KMH) * 60) || 1;
    return { order, distanceKm: dist, etaMinutes: eta };
  }, [ordersQueue, effectiveCurrentLocation]);

  const fareBreakdown = useMemo(() => {
    if (!popupMetrics?.distanceKm) {
      return { base: undefined, distance: undefined, total: undefined, tip: undefined };
    }
    const base = BASE_FARE;
    const distance = popupMetrics.distanceKm * RATE_PER_KM;
    const tip = 0;
    const total = calculateFare(popupMetrics.distanceKm, earningsMultiplier) + tip;
    return { base, distance, tip, total };
  }, [earningsMultiplier, popupMetrics?.distanceKm]);

  const mapRegion = useMemo<Region>(() => {
    if (effectiveCurrentLocation) {
      return {
        latitude: effectiveCurrentLocation.latitude,
        longitude: effectiveCurrentLocation.longitude,
        latitudeDelta: 0.03,
        longitudeDelta: 0.03,
      };
    }
    return APP_CONFIG.LOCATION.DEFAULT_REGION;
  }, [effectiveCurrentLocation]);

  const ensureCar = useCallback(async (userId: string) => {
    try {
      const { data: cars, errors } = await (client as any).models.Car.list({
        filter: { driverUsername: { eq: userId } }
      });
      const existing = cars?.[0];
      if (existing) {
        setCar(existing);
        setDriverStatus(existing.isAvailable ? 'ONLINE' : 'OFFLINE');
        return existing;
      }

      const defaultLocation = currentLocation ?? {
        latitude: APP_CONFIG.LOCATION.DEFAULT_REGION.latitude,
        longitude: APP_CONFIG.LOCATION.DEFAULT_REGION.longitude,
        heading: 0,
      };

      const { data: created } = await (client as any).models.Car.create({
        type: 'UberX',
        isAvailable: false,
        driverUsername: userId,
        latitude: defaultLocation.latitude,
        longitude: defaultLocation.longitude,
        heading: defaultLocation.heading ?? 0,
      });

      if (created) {
        setCar(created);
        setDriverStatus('OFFLINE');
        return created;
      }
    } catch (error) {
      console.warn('Error ensuring car', error);
    }
    return null;
  }, [currentLocation]);

  useEffect(() => {
    if (!user?.userId) return;
    (async () => {
      try {
        const resolvedCar = await ensureCar(user.userId);
        if (resolvedCar) {
          await bootstrapOpenOrders(resolvedCar);
        }
      } finally {
        setLoadingCar(false);
      }
    })();
  }, [ensureCar, user?.userId]);

  // Cargar zonas de demanda al ponerse online (caché TTL 5min → casi sin costo)
  useEffect(() => {
    if (!isOnline) return;
    getDemandZones(user?.city).then(setDemandZones).catch(() => {});
  }, [isOnline, user?.city]);

  // Mostrar preferencias al aceptar una nueva orden
  useEffect(() => {
    if (activeOrder && driverStatus === 'PICKING_UP_CLIENT') {
      setShowPreferences(true);
    }
  }, [activeOrder?.id, driverStatus]);

  // Location permission is handled inside useDriverLocation hook

  const destinationLocation = useMemo(() => {
    if (!activeOrder) return null;
    if (driverStatus === 'PICKING_UP_CLIENT' && effectiveCurrentLocation) {
      return {
        latitude: activeOrder.originLat,
        longitude: activeOrder.originLng,
      };
    }
    return {
      latitude: activeOrder.destLat,
      longitude: activeOrder.destLng,
    };
  }, [activeOrder, driverStatus, effectiveCurrentLocation]);

  const originLocation = effectiveCurrentLocation
    ? { latitude: effectiveCurrentLocation.latitude, longitude: effectiveCurrentLocation.longitude }
    : (activeOrder ? { latitude: activeOrder.originLat, longitude: activeOrder.originLng } : null);

  const previewOriginLocation = useMemo(
    () =>
      effectiveCurrentLocation
        ? {
          latitude: effectiveCurrentLocation.latitude,
          longitude: effectiveCurrentLocation.longitude,
        }
        : null,
    [effectiveCurrentLocation],
  );

  const canRenderDirections = Boolean(
    originLocation &&
    destinationLocation &&
    activeOrder &&
    GOOGLE_MAPS_API_KEY
  );

  const previewPickupLocation = useMemo(() => {
    if (!previewOrder) return null;
    return {
      latitude: previewOrder.originLat,
      longitude: previewOrder.originLng,
    };
  }, [previewOrder]);

  const previewDestinationLocation = useMemo(() => {
    if (!previewOrder) return null;
    return {
      latitude: previewOrder.destLat,
      longitude: previewOrder.destLng,
    };
  }, [previewOrder]);

  const canPreviewToPickup = Boolean(
    shouldShowPreview &&
    previewOriginLocation &&
    previewPickupLocation &&
    GOOGLE_MAPS_API_KEY,
  );

  const canPreviewTrip = Boolean(
    shouldShowPreview &&
    previewPickupLocation &&
    previewDestinationLocation &&
    GOOGLE_MAPS_API_KEY,
  );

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

  const onDirectionReady = (result: any) => {
    const now = Date.now();
    if (now - lastNavigationSyncRef.current < 5000) {
      return;
    }
    lastNavigationSyncRef.current = now;

    setTravelInfo((prev) => {
      const sameDistance = typeof prev.distance === 'number' && Math.abs(prev.distance - result.distance) < 0.05;
      const sameDuration = typeof prev.duration === 'number' && Math.abs(prev.duration - result.duration) < 0.5;
      if (sameDistance && sameDuration) return prev;
      return { distance: result.distance, duration: result.duration };
    });

    const firstStep = result?.legs?.[0]?.steps?.[0];
    const nextDistance = firstStep?.distance?.text;
    const nextDistanceMeters = firstStep?.distance?.value;
    const nextInstructionRaw = sanitizeInstructionText(firstStep?.html_instructions);
    const nextInstruction = translateInstruction(nextInstructionRaw, t);
    const nextManeuver = firstStep?.maneuver;
    if (nextDistance || nextInstruction) {
      setNavigationInstruction({
        distanceText: nextDistance,
        instructionText: nextInstruction,
        maneuver: nextManeuver,
        distanceMeters: nextDistanceMeters,
      });
    }

    if (!activeOrder) return;

    if (driverStatus === 'PICKING_UP_CLIENT' && result.distance <= APP_CONFIG.LOCATION.NEAR_THRESHOLD_KM) {
      markOrderStarted();
    }

    if (driverStatus === 'STARTED' && result.distance <= APP_CONFIG.LOCATION.NEAR_THRESHOLD_KM) {
      setDriverStatus('STARTED');
    }
  };

  const showRidePhaseUi = Boolean(
    activeOrder && (driverStatus === 'PICKING_UP_CLIENT' || driverStatus === 'STARTED'),
  );
  const showCompleteRidePanel = Boolean(activeOrder && driverStatus === 'STARTED');
  const isNearDestination = typeof travelInfo.distance === 'number' && travelInfo.distance <= APP_CONFIG.LOCATION.NEAR_THRESHOLD_KM;
  const canCompleteRide =
    Boolean(activeOrder && driverStatus === 'STARTED') &&
    (APP_CONFIG.ORDERS.ALLOW_MANUAL_COMPLETE_WHEN_STARTED || isNearDestination);
  const ridePhaseLabel =
    driverStatus === 'STARTED' ? t('home.droppingOffRider') : t('home.pickingUpClient');
  const instructionDistance = formatStepDistance(
    navigationInstruction.distanceMeters,
    navigationInstruction.distanceText,
  );
  const instructionTitle =
    navigationInstruction.instructionText ||
    (driverStatus === 'STARTED' ? t('home.headToDestination') : t('home.headToPickup'));
  const instructionIcon = getInstructionIconName(navigationInstruction.maneuver);
  const activeRiderLabel = activeOrder?.passengerUsername || t('home.clientFallback');
  const completeRideLabel = t('home.completeRide', { rideType: activeOrder?.type?.toUpperCase() || 'RIDE' });
  const isGoDisabled = isTogglingAvailability || loadingCar;

  const openMainMenu = () => {
    if (onOpenDrawer) {
      onOpenDrawer();
    } else {
      setMenuVisible(true);
    }
  };

  const closeMainMenu = () => {
    setMenuVisible(false);
  };

  const handleSwitchAccountFromMenu = async () => {
    closeMainMenu();
    try {
      await onSwitchAccount();
    } catch (error) {
      console.warn('Error switching account', error);
    }
  };
  const goFabBackground = goPowerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['#0f172a', '#22c55e'],
  });
  const goFabBorderColor = goPowerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['#e2e8f0', '#dcfce7'],
  });
  const goFabTextColor = goPowerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['#f8fafc', '#052e16'],
  });
  const goFabScale = goPowerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.06],
  });
  const goGlowOpacity = goPowerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 0.35],
  });
  const goGlowScale = goPowerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.22],
  });

  const handleOpenCancelModal = () => {
    closeMainMenu();
    if (!activeOrder) return;
    setIsCancelModalVisible(true);
  };

  const handleConfirmCancel = async (reason: string) => {
    setIsCancelModalVisible(false);
    await handleCancelTrip(reason);
  };

  if (showRatingScreen && completedOrder) {
    return (
      <RatingScreen
        riderName={completedOrder.passengerUsername}
        onSubmit={() => {
          setShowRatingScreen(false);
          finishCompletedFlow();
        }}
        onSkip={() => {
          setShowRatingScreen(false);
          finishCompletedFlow();
        }}
      />
    );
  }

  if (completedOrder && !showRatingScreen) {
    return (
      <TripSummaryScreen
        order={completedOrder}
        fareTotal={completedOrder.fareTotal ?? 0}
        distanceKm={travelInfo.distance ?? 0}
        durationMin={travelInfo.duration ?? 0}
        onContinue={() => setShowRatingScreen(true)}
      />
    );
  }

  return (
    <GestureHandlerRootView style={styles.container}>
      <MapView
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_GOOGLE}
        showsUserLocation={hasLocationPermission}
        followsUserLocation={false}
        showsMyLocationButton
        onUserLocationChange={handleUserLocationChange}
        initialRegion={mapRegion}
      >
        {effectiveCurrentLocation && (
          <DriverCarMarker 
            latitude={effectiveCurrentLocation.latitude}
            longitude={effectiveCurrentLocation.longitude}
            heading={effectiveCurrentLocation.heading ?? 0}
          />
        )}

        {/* ── Zonas de alta demanda (heatmap) ─────────────────────────────── */}
        {!activeOrder && demandZones.map(zone => (
          <Polygon
            key={zone.id}
            coordinates={zone.coordinates}
            fillColor={DEMAND_COLORS[zone.level].fill}
            strokeColor={DEMAND_COLORS[zone.level].stroke}
            strokeWidth={1.5}
            tappable={false}
          />
        ))}

        {canRenderDirections && (
          <MapViewDirections
            origin={originLocation!}
            destination={destinationLocation!}
            apikey={GOOGLE_MAPS_API_KEY}
            language={mapDirectionsLanguage}
            strokeWidth={6}
            strokeColor="#111827"
            onReady={onDirectionReady}
            onError={(errorMessage) => console.warn('Active route directions error', errorMessage)}
          />
        )}

        {canPreviewToPickup && (
          <MapViewDirections
            origin={previewOriginLocation!}
            destination={previewPickupLocation!}
            apikey={GOOGLE_MAPS_API_KEY}
            language={mapDirectionsLanguage}
            strokeWidth={4}
            strokeColor="#2563eb"
            lineDashPattern={[12, 8]}
            onError={(errorMessage) => console.warn('Preview to pickup directions error', errorMessage)}
          />
        )}

        {canPreviewTrip && (
          <MapViewDirections
            origin={previewPickupLocation!}
            destination={previewDestinationLocation!}
            apikey={GOOGLE_MAPS_API_KEY}
            language={mapDirectionsLanguage}
            strokeWidth={4}
            strokeColor="#9ca3af"
            lineDashPattern={[6, 6]}
            onError={(errorMessage) => console.warn('Preview destination directions error', errorMessage)}
          />
        )}

        {activeOrder && (
          <Marker
            coordinate={{
              latitude: activeOrder.originLat,
              longitude: activeOrder.originLng,
            }}
            pinColor="#ffb300"
            title={t('home.pickup')}
            tracksViewChanges={false}
          />
        )}
        {activeOrder && driverStatus !== 'PICKING_UP_CLIENT' && (
          <Marker
            coordinate={{
              latitude: activeOrder.destLat,
              longitude: activeOrder.destLng,
            }}
            pinColor="#4fc3f7"
            title={t('home.destination')}
            tracksViewChanges={false}
          />
        )}

        {shouldShowPreview && previewPickupLocation && (
          <Marker
            coordinate={previewPickupLocation}
            pinColor="#ffb300"
            title={t('home.pickup')}
            tracksViewChanges={false}
          />
        )}

        {shouldShowPreview && previewDestinationLocation && (
          <Marker
            coordinate={previewDestinationLocation}
            pinColor="#111827"
            title={t('home.destination')}
            tracksViewChanges={false}
          />
        )}
      </MapView>

      {/* ── Preferencias del pasajero (floating card) ──────────────────── */}
      {showPreferences && activeOrder && (
        <PassengerPreferencesCard
          preferences={activeOrder.preferences ?? ['quiet_ride']}
          passengerName={activeOrder.passengerUsername}
          onDismiss={() => setShowPreferences(false)}
        />
      )}

      <View style={styles.overlay} pointerEvents="box-none">
        {showPopup && (
          <TouchableOpacity
            style={styles.declineChip}
            onPress={handleDecline}
            accessibilityRole="button"
            accessibilityLabel={t('home.decline')}
            accessibilityHint="Rechaza la solicitud de viaje actual"
          >
            <Icon name="close" size={12} color="#fff" importantForAccessibility="no" />
            <Text style={styles.declineChipText}>{t('home.decline')}</Text>
          </TouchableOpacity>
        )}

        <View style={styles.topRow}>
          <TouchableOpacity
            style={styles.circleButton}
            onPress={openMainMenu}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Abrir menú principal"
            accessibilityHint="Muestra opciones de cuenta y configuración"
          >
            <Icon name="menu" size={18} color="#0f172a" importantForAccessibility="no" />
          </TouchableOpacity>
        </View>

        <View
          style={styles.sessionBanner}
          accessible
          accessibilityRole="text"
          accessibilityLabel={`Estado: ${isOnline ? 'En línea' : 'Desconectado'}. Conductor: ${
            user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : t('home.clientFallback')
          }. Ganancias de sesión: ${formatCurrency(totalEarnings)}`}
        >
          <View style={[styles.sessionBadge, isOnline ? styles.sessionBadgeOnline : styles.sessionBadgeOffline]} importantForAccessibility="no">
            <Text style={styles.sessionBadgeText}>{isOnline ? 'ONLINE' : 'OFFLINE'}</Text>
          </View>
          <Text style={styles.sessionName} numberOfLines={1} importantForAccessibility="no">
            {user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : t('home.clientFallback')}
          </Text>
          <Text style={styles.sessionEarnings} importantForAccessibility="no">{formatCurrency(totalEarnings)}</Text>
        </View>

        {showRidePhaseUi && (
          <View
            style={styles.pickupNavCard}
            accessible
            accessibilityRole="text"
            accessibilityLabel={`Navegación: ${instructionTitle}. En ${instructionDistance}. ${ridePhaseLabel}`}
            accessibilityLiveRegion="polite"
          >
            <View style={styles.pickupNavTop} importantForAccessibility="no">
              <Icon name={instructionIcon} size={18} color="#fff" importantForAccessibility="no" />
              <View style={styles.pickupNavTextWrap}>
                <Text style={styles.pickupNavDistance}>{instructionDistance}</Text>
                <Text style={styles.pickupNavTitle}>{instructionTitle}</Text>
              </View>
            </View>
            <View style={styles.pickupNavSubRow} importantForAccessibility="no">
              <Icon name="map-marker" size={13} color="#d1d5db" importantForAccessibility="no" />
              <Text style={styles.pickupNavSubtext}>{ridePhaseLabel}</Text>
            </View>
          </View>
        )}

        <View style={styles.goFabWrap}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.goFabGlow,
              {
                opacity: goGlowOpacity,
                transform: [{ scale: goGlowScale }],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.goFab,
              {
                backgroundColor: goFabBackground,
                borderColor: goFabBorderColor,
                transform: [{ scale: goFabScale }],
              },
            ]}
          >
            <TouchableOpacity
              style={styles.goFabPressable}
              disabled={isGoDisabled}
              onPress={() => {
                if (isGoDisabled) return;
                if (activeOrder) {
                  if (driverStatus === 'PICKING_UP_CLIENT') {
                    markOrderStarted();
                    return;
                  }
                  if (driverStatus === 'STARTED') {
                    return;
                  }
                }
                toggleAvailability();
              }}
              accessibilityRole="button"
              accessibilityLabel={
                activeOrder
                  ? driverStatus === 'PICKING_UP_CLIENT'
                    ? 'Iniciar viaje — el pasajero ya está a bordo'
                    : 'Viaje en curso'
                  : isOnline
                  ? 'Desconectarse — dejar de recibir viajes'
                  : 'Conectarse — empezar a recibir viajes'
              }
              accessibilityState={{ disabled: isGoDisabled, busy: isTogglingAvailability }}
            >
              <Animated.Text style={[styles.goFabText, { color: goFabTextColor }]}>GO</Animated.Text>
            </TouchableOpacity>
          </Animated.View>
        </View>

        {/* Controles Flotantes Izquierdos */}
        {!showRidePhaseUi && !showCompleteRidePanel && (
          <View style={styles.floatingControlsLeft}>
            <TouchableOpacity
              style={styles.shieldFloatingButton}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Seguridad"
              accessibilityHint="Accede a las opciones de seguridad de Go Deluxe"
            >
              <Icon name="shield-half-full" size={24} color="#3b82f6" importantForAccessibility="no" />
            </TouchableOpacity>
          </View>
        )}

        {/* ── Botón SOS — visible cuando el conductor está en línea (US-68) ── */}
        {isOnline && (
          <TouchableOpacity
            style={styles.sosButton}
            activeOpacity={0.85}
            onPress={() => {
              Alert.alert(
                '🆘 Emergencia',
                '¿Necesitas ayuda? Selecciona una opción:',
                [
                  {
                    text: 'Llamar al 911',
                    style: 'destructive',
                    onPress: () => Linking.openURL('tel:911'),
                  },
                  {
                    text: 'Llamar a soporte GoDeluxe',
                    onPress: () => Linking.openURL('tel:+525500000000'),
                  },
                  { text: 'Cancelar', style: 'cancel' },
                ],
              );
            }}
            accessibilityRole="button"
            accessibilityLabel="Botón de emergencia SOS"
            accessibilityHint="Abre opciones de emergencia: llamar al 911 o a soporte GoDeluxe"
          >
            <Text style={styles.sosText}>SOS</Text>
          </TouchableOpacity>
        )}

        {/* ── Leyenda Heatmap — visible siempre que no hay viaje activo ── */}
        {!activeOrder && demandZones.length > 0 && (
          <View style={styles.heatmapLegend} pointerEvents="none">
            <View style={styles.heatmapLegendRow}>
              <View style={[styles.heatmapDot, { backgroundColor: 'rgba(239,68,68,0.75)' }]} />
              <Text style={styles.heatmapLegendText}>Alta demanda</Text>
            </View>
            <View style={styles.heatmapLegendRow}>
              <View style={[styles.heatmapDot, { backgroundColor: 'rgba(234,179,8,0.75)' }]} />
              <Text style={styles.heatmapLegendText}>Demanda media</Text>
            </View>
            <View style={styles.heatmapLegendRow}>
              <View style={[styles.heatmapDot, { backgroundColor: 'rgba(34,197,94,0.75)' }]} />
              <Text style={styles.heatmapLegendText}>Baja demanda</Text>
            </View>
          </View>
        )}

        <View style={[styles.bottomStatus, showCompleteRidePanel && styles.bottomStatusRaised]}>
          {showRidePhaseUi ? (
            <View style={styles.pickupProgressCard}>
              <TouchableOpacity style={styles.bottomIconButton}>
                <Icon name="tune-vertical" size={18} color="#111827" />
              </TouchableOpacity>

              <View style={styles.pickupProgressCenter}>
                <Text style={styles.pickupProgressMain}>
                  {t('popup.minutesShort', { value: travelInfo.duration?.toFixed(0) ?? '--' })} • {t('popup.distanceShort', {
                    value: travelInfo.distance?.toFixed(1) ?? '--',
                  })}
                </Text>
                <Text style={styles.pickupProgressSub}>{ridePhaseLabel}</Text>
              </View>

              <TouchableOpacity style={styles.bottomIconButton}>
                <Icon name="format-list-bulleted" size={18} color="#111827" />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.statusPillRow}>
              <TouchableOpacity style={styles.bottomIconButton} activeOpacity={0.7}>
                <Icon name="tune-variant" size={22} color="#111827" />
              </TouchableOpacity>
              
              <Text style={styles.statusLabel}>
                {isOnline ? t('home.online') : t('home.offline')}
              </Text>

            </View>
          )}
        </View>

        {showCompleteRidePanel && (
          <View style={styles.completeRidePanel}>
            <View style={styles.completeRideTopRow}>
              <TouchableOpacity
                style={styles.completeRideIconButton}
                accessibilityRole="button"
                accessibilityLabel={`Llamar a ${activeRiderLabel}`}
              >
                <Icon name="phone" size={18} color="#111827" importantForAccessibility="no" />
              </TouchableOpacity>

              <Text
                style={styles.completeRideRider}
                accessible
                accessibilityRole="text"
                accessibilityLabel={`Pasajero: ${activeRiderLabel}`}
              >{activeRiderLabel}</Text>

              <TouchableOpacity
                style={styles.completeRideIconButton}
                accessibilityRole="button"
                accessibilityLabel={`Ver perfil de ${activeRiderLabel}`}
              >
                <Icon name="account" size={18} color="#111827" importantForAccessibility="no" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.completeRideAction, !canCompleteRide && styles.completeRideActionDisabled]}
              onPress={markOrderCompleted}
              disabled={!canCompleteRide}
              accessibilityRole="button"
              accessibilityLabel={completeRideLabel}
              accessibilityHint={canCompleteRide ? 'Finaliza el viaje actual' : 'Acércate más al destino para poder finalizar'}
              accessibilityState={{ disabled: !canCompleteRide }}
            >
              <Icon name="arrow-right-bold" size={16} color="#fff" importantForAccessibility="no" />
              <Text style={styles.completeRideActionText}>{completeRideLabel}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {showPopup && ordersQueue[0] && popupMetrics && (
        <NewOrderPopup
          order={ordersQueue[0]}
          distanceKm={popupMetrics.distanceKm}
          durationMin={popupMetrics.etaMinutes}
          fareTotal={fareBreakdown.total}
          fareBase={fareBreakdown.base}
          fareDistance={fareBreakdown.distance}
          tipAmount={fareBreakdown.tip}
          driverName={user?.userId}
          googleMapsApiKey={GOOGLE_MAPS_API_KEY}
          originLocation={effectiveCurrentLocation ? { latitude: effectiveCurrentLocation.latitude, longitude: effectiveCurrentLocation.longitude } : null}
          pickupLocation={nextOrder ? { latitude: nextOrder.originLat, longitude: nextOrder.originLng } : null}
          onAccept={handleAccept}
          onDecline={handleDecline}
        />
      )}

      <HomeMenuSheet
        visible={menuVisible}
        styles={styles}
        hasActiveOrder={Boolean(activeOrder)}
        onClose={closeMainMenu}
        onSwitchAccount={handleSwitchAccountFromMenu}
        onCancelTripPress={handleOpenCancelModal}
      />

      <CancelTripModal
        visible={isCancelModalVisible}
        onConfirm={handleConfirmCancel}
        onDismiss={() => setIsCancelModalVisible(false)}
      />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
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
    top: 68,
    left: 16,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 8,
  },
  declineChipText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  topRow: {
    marginTop: 14,
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  circleButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(248,250,252,0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 8,
  },
  sessionBanner: {
    marginTop: 12,
    marginHorizontal: 16,
    borderRadius: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderWidth: 1,
    borderColor: '#1e293b',
    paddingHorizontal: 10,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    flex: 1,
    color: '#f8fafc',
    fontSize: 13,
    fontWeight: '700',
  },
  sessionEarnings: {
    color: '#22c55e',
    fontSize: 13,
    fontWeight: '800',
  },
  pickupNavCard: {
    marginTop: 14,
    marginHorizontal: 16,
    backgroundColor: '#0f172a',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1e293b',
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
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
    color: '#d1d5db',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 1,
  },
  pickupNavTitle: {
    color: '#fff',
    fontSize: 31 / 2,
    fontWeight: '800',
  },
  pickupNavSubRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pickupNavSubtext: {
    color: '#d1d5db',
    fontSize: 12,
    fontWeight: '500',
  },
  cashPill: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    minWidth: 104,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 24,
    shadowColor: '#000',
    shadowOpacity: 0.22,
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
    bottom: 124,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goFabGlow: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#22c55e',
  },
  goFab: {
    width: 104,
    height: 104,
    borderRadius: 52,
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
    borderRadius: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goFabText: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  bottomStatus: {
    position: 'absolute',
    bottom: 18,
    left: 0,
    right: 0,
    alignItems: 'center',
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
    backgroundColor: 'rgba(15,23,42,0.88)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 7,
    borderWidth: 1,
    borderColor: '#1e293b',
    shadowColor: '#000',
    shadowOpacity: 0.25,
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
    color: '#e2e8f0',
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
    color: '#0f172a',
    fontSize: 14,
    fontWeight: '800',
  },
  pickupProgressSub: {
    color: '#6b7280',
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
    backgroundColor: '#0f172a',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  completeRideActionDisabled: {
    backgroundColor: '#94a3b8',
  },
  completeRideActionText: {
    color: '#fff',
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
    color: '#0f172a',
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
    color: '#0f172a',
    fontSize: 22,
    fontWeight: '800',
  },
  menuSubtitle: {
    color: '#64748b',
    fontSize: 13,
    fontWeight: '500',
    marginTop: 3,
    marginBottom: 14,
  },
  menuActionPrimary: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: '#0f172a',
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
  driverCarMarker: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#111827',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 8,
  },
  // ── SOS Button (US-68) ──────────────────────────────────────────────────────
  sosButton: {
    position: 'absolute',
    bottom: 140,
    right: 16,
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#ef4444',
    shadowOpacity: 0.55,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 12,
    zIndex: 50,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  sosText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 1,
  },
});
