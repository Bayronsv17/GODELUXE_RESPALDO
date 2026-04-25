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
  Modal,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polygon, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import MapViewDirections from 'react-native-maps-directions';
import Icon from 'react-native-vector-icons/Ionicons';
import MaterialIcon from 'react-native-vector-icons/MaterialIcons';
import MaterialCommunityIcon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { client } from '../services/amplifyConfig';
import { getOrderById, listCarsByUser, listNewOrders, listUnfulfilledOrders } from '../graphql/queries';
import { createCar, updateCar, updateOrder } from '../graphql/mutations';
import { calculateFare, BASE_FARE, RATE_PER_KM } from '../utils/fareUtils';
import CancelTripModal from '../components/CancelTripModal';
import PassengerPreferencesCard from '../components/PassengerPreferencesCard';
import { HomeMenuSheet } from '../components/HomeMenuSheet';
import TripSummaryScreen from './TripSummaryScreen';
import RatingScreen from './RatingScreen';
import ChatScreen from './ChatScreen';
import { Car, DriverAccount, DriverStatus, Order } from '../types';
import { haversineDistanceKm, EARTH_RADIUS_KM } from '../utils/locationUtils';
import { useDriverLocation, DriverLocation } from '../hooks/useDriverLocation';
import { useOrderManagement } from '../hooks/useOrderManagement';
import { APP_CONFIG } from '../config/appConfig';
import { getDemandZones, DemandZone, DEMAND_COLORS } from '../utils/demandZonesService';
import { L } from '../theme/layout';

// Nuevos componentes de estado
import { HomeStateOffline } from '../components/home/HomeStateOffline';
import { HomeStateOnline } from '../components/home/HomeStateOnline';
import { HomeStateRequest } from '../components/home/HomeStateRequest';
import { HomeStateTrip } from '../components/home/HomeStateTrip';

type HomeUIState = 'OFFLINE' | 'ONLINE' | 'REQUEST' | 'TRIP';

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

/**
 * Driver Marker memoizado para evitar ghosting en Android.
 * tracksViewChanges={false} es clave para el rendimiento.
 */
import AnimatedReanimated, { 
  useSharedValue, 
  useAnimatedStyle, 
  withRepeat, 
  withTiming, 
  interpolate 
} from 'react-native-reanimated';

const PulseMarker = ({ isOnline }: { isOnline: boolean }) => {
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (isOnline) {
      pulse.value = withRepeat(
        withTiming(1, { duration: 2000 }),
        -1,
        false
      );
    } else {
      pulse.value = 0;
    }
  }, [isOnline]);

  const animatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ scale: interpolate(pulse.value, [0, 1], [1, 2.5]) }],
      opacity: interpolate(pulse.value, [0, 0.5, 1], [0.4, 0.2, 0]),
    };
  });

  if (!isOnline) return null;

  return (
    <AnimatedReanimated.View
      style={[
        {
          position: 'absolute',
          width: 40,
          height: 40,
          borderRadius: 20,
          backgroundColor: '#34C759',
        },
        animatedStyle,
      ]}
    />
  );
};

const DriverCarMarker = memo(({ latitude, longitude, heading, isOnline }: { latitude: number, longitude: number, heading?: number, isOnline: boolean }) => (
  <Marker
    coordinate={{ latitude, longitude }}
    anchor={{ x: 0.5, y: 0.5 }}
    flat
    rotation={heading ?? 0}
    tracksViewChanges={true} // Cambiado a true para soportar la animación interna
  >
    <View style={{ alignItems: 'center', justifyContent: 'center', width: 100, height: 100 }}>
      <View style={localStyles.driverCarMarker}>
        <Icon name="car" size={18} color="#ffffff" />
      </View>
    </View>
  </Marker>
), (prev, next) => (
  prev.latitude === next.latitude && 
  prev.longitude === next.longitude && 
  prev.heading === next.heading &&
  prev.isOnline === next.isOnline
));


const localStyles = StyleSheet.create({
  driverCarMarker: {
    backgroundColor: '#1C1C1E', // Match client highlight
    padding: 6,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#ffffff',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 8,
  },
});

import { useDriverStore } from '../store/useDriverStore';

export default function HomeScreen({ onSwitchAccount, onOpenDrawer }: { onSwitchAccount: () => Promise<void> | void; onOpenDrawer?: () => void }) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const { driverAccount: user } = useDriverStore();
  const mapRef = useRef<MapView | null>(null);
  const goPowerAnim = useRef(new Animated.Value(0)).current;
  const previewFittedOrderIdRef = useRef<string | null>(null);
  const lastNavigationSyncRef = useRef<number>(0);
  const isTogglingRef = useRef(false);
  const [car, setCar] = useState<Car | null>(null);

  const { currentLocation, hasLocationPermission, handleUserLocationChange } = useDriverLocation(car, setCar, mapRef as any, user?.userId);

  const [travelInfo, setTravelInfo] = useState<TravelInfo>({});
  const [navigationInstruction, setNavigationInstruction] = useState<NavigationInstruction>({});
  const [loadingCar, setLoadingCar] = useState(true);
  const [menuVisible, setMenuVisible] = useState(false);
  const [isCancelModalVisible, setIsCancelModalVisible] = useState(false);
  const [isChatVisible, setIsChatVisible] = useState(false);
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
    driverId: user?.userId,           // UUID de Cognito = driverId del backend REST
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

  const uiState = useMemo<HomeUIState>(() => {
    if (activeOrder) return 'TRIP';
    if (showPopup) return 'REQUEST';
    if (isOnline) return 'ONLINE';
    return 'OFFLINE';
  }, [activeOrder, showPopup, isOnline]);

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
    if (car) return; // Ya se aseguró el coche, no volver a disparar el bootstrap con cada cambio de currentLocation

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
  }, [ensureCar, user?.userId, car]);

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

  // Sincronizar animaciones del botón GO con el estado online
  useEffect(() => {
    Animated.timing(goPowerAnim, {
      toValue: isOnline ? 1 : 0,
      duration: 350,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: false, // El color de fondo y borde no soportan native driver
    }).start();
  }, [isOnline, goPowerAnim]);

  // Location permission is handled inside useDriverLocation hook

  const destinationLocation = useMemo(() => {
    if (!activeOrder) return null;
    if (driverStatus === 'PICKING_UP_CLIENT' && effectiveCurrentLocation) {
      return {
        latitude: Number(activeOrder.originLat.toFixed(4)),
        longitude: Number(activeOrder.originLng.toFixed(4)),
      };
    }
    return {
      latitude: Number(activeOrder.destLat.toFixed(4)),
      longitude: Number(activeOrder.destLng.toFixed(4)),
    };
  }, [activeOrder, driverStatus, effectiveCurrentLocation]);

  const originLocation = useMemo(() => {
    if (effectiveCurrentLocation) {
      return { 
        latitude: Number(effectiveCurrentLocation.latitude.toFixed(4)), 
        longitude: Number(effectiveCurrentLocation.longitude.toFixed(4)) 
      };
    }
    if (activeOrder) {
      return { 
        latitude: Number(activeOrder.originLat.toFixed(4)), 
        longitude: Number(activeOrder.originLng.toFixed(4)) 
      };
    }
    return null;
  }, [effectiveCurrentLocation, activeOrder]);

  const previewOriginLocation = useMemo(
    () =>
      effectiveCurrentLocation
        ? {
            latitude: Number(effectiveCurrentLocation.latitude.toFixed(4)),
            longitude: Number(effectiveCurrentLocation.longitude.toFixed(4)),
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
    outputRange: ['#e2e8f0', '#22c55e'],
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
            isOnline={isOnline}
          />
        )}

        {/* ── Zonas de alta demanda (heatmap) ─────────────────────────────── */}
        {/* Zonas de demanda desactivadas por diseño */}

        {canRenderDirections && (
          <>
            <MapViewDirections
              origin={originLocation!}
              destination={destinationLocation!}
              apikey={GOOGLE_MAPS_API_KEY}
              language={mapDirectionsLanguage}
              strokeWidth={9}
              strokeColor="rgba(0, 0, 0, 0.2)"
              lineCap="round"
              lineJoin="round"
              resetOnChange={false}
            />
            <MapViewDirections
              origin={originLocation!}
              destination={destinationLocation!}
              apikey={GOOGLE_MAPS_API_KEY}
              language={mapDirectionsLanguage}
              strokeWidth={5}
              strokeColor="#1C1C1E"
              lineCap="round"
              lineJoin="round"
              resetOnChange={false}
              onReady={onDirectionReady}
              onError={(errorMessage) => console.warn('Active route directions error', errorMessage)}
            />
          </>
        )}

        {canPreviewToPickup && (
          <>
            <MapViewDirections
              origin={previewOriginLocation!}
              destination={previewPickupLocation!}
              apikey={GOOGLE_MAPS_API_KEY}
              language={mapDirectionsLanguage}
              strokeWidth={8}
              strokeColor="rgba(255, 255, 255, 0.8)"
              lineCap="round"
              lineJoin="round"
              resetOnChange={false}
            />
            <MapViewDirections
              origin={previewOriginLocation!}
              destination={previewPickupLocation!}
              apikey={GOOGLE_MAPS_API_KEY}
              language={mapDirectionsLanguage}
              strokeWidth={4}
              strokeColor="#38bdf8"
              lineDashPattern={[12, 10]}
              lineCap="round"
              lineJoin="round"
              resetOnChange={false}
              onError={(errorMessage) => console.warn('Preview to pickup directions error', errorMessage)}
            />
          </>
        )}

        {canPreviewTrip && (
          <>
            <MapViewDirections
              origin={previewPickupLocation!}
              destination={previewDestinationLocation!}
              apikey={GOOGLE_MAPS_API_KEY}
              language={mapDirectionsLanguage}
              strokeWidth={7}
              strokeColor="rgba(255, 255, 255, 0.6)"
              lineCap="round"
              lineJoin="round"
            />
            <MapViewDirections
              origin={previewPickupLocation!}
              destination={previewDestinationLocation!}
              apikey={GOOGLE_MAPS_API_KEY}
              language={mapDirectionsLanguage}
              strokeWidth={3}
              strokeColor="#8E8E93"
              lineDashPattern={[8, 8]}
              lineCap="round"
              lineJoin="round"
              onError={(errorMessage) => console.warn('Preview destination directions error', errorMessage)}
            />
          </>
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
        {/* Capa de oscurecimiento del mapa para el estado REQUEST */}
        {uiState === 'REQUEST' && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.4)' }]} pointerEvents="none" />
        )}

        {/* Header persistente (Botón Menú) */}
        <View style={styles.topRow}>
          <TouchableOpacity
            style={styles.circleButton}
            onPress={openMainMenu}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.hamburgerIcon}>☰</Text>
          </TouchableOpacity>
        </View>

        {/* Renderizado condicional basado en el estado (UI State Machine) */}
        {uiState === 'OFFLINE' && (
          <HomeStateOffline 
            onConnect={toggleAvailability} 
            loading={isTogglingAvailability} 
          />
        )}

        {uiState === 'ONLINE' && (
          <HomeStateOnline 
            onDisconnect={toggleAvailability} 
            loading={isTogglingAvailability} 
          />
        )}

        {uiState === 'REQUEST' && popupMetrics && (
          <HomeStateRequest
            order={ordersQueue[0]}
            distanceKm={popupMetrics.distanceKm}
            etaMinutes={popupMetrics.etaMinutes}
            onAccept={handleAccept}
            onDecline={handleDecline}
          />
        )}

        {uiState === 'TRIP' && activeOrder && (
          <HomeStateTrip 
            order={activeOrder}
            instructionTitle={instructionTitle}
            instructionDistance={instructionDistance}
            instructionIcon={instructionIcon}
            onComplete={markOrderCompleted}
            onContact={() => setIsChatVisible(true)}
            onCancel={handleOpenCancelModal}
            onNavigate={() => {
              const lat = driverStatus === 'PICKING_UP_CLIENT' ? activeOrder.originLat : activeOrder.destLat;
              const lng = driverStatus === 'PICKING_UP_CLIENT' ? activeOrder.originLng : activeOrder.destLng;
              const url = Platform.select({
                ios: `maps:0,0?q=${lat},${lng}`,
                android: `geo:0,0?q=${lat},${lng}`,
              });
              if (url) Linking.openURL(url);
            }}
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

      <CancelTripModal
        visible={isCancelModalVisible}
        onConfirm={handleConfirmCancel}
        onDismiss={() => setIsCancelModalVisible(false)}
      />

      <Modal
        visible={isChatVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setIsChatVisible(false)}
      >
        {activeOrder && user && (
          <ChatScreen
            orderId={activeOrder.id}
            driver={user}
            onClose={() => setIsChatVisible(false)}
          />
        )}
      </Modal>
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
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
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
  driverCarMarker: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#1C1C1E',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 8,
  },

});
