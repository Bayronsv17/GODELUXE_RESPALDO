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
import MapView, { Marker, Polygon, Polyline, PROVIDER_GOOGLE, Region, Circle } from 'react-native-maps';
import MapViewDirections from 'react-native-maps-directions';
import Icon from 'react-native-vector-icons/Ionicons';
import MaterialIcon from 'react-native-vector-icons/MaterialIcons';
import MaterialCommunityIcon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';
import { T } from '../theme/typography';
import { C } from '../theme/colors';
import { client } from '../services/amplifyConfig';
import { listUserCars, createDriverCar, updateOrderData } from '../services/amplifyDataService';
import CancelTripModal from '../components/CancelTripModal';
import PassengerPreferencesCard from '../components/PassengerPreferencesCard';
import { HomeMenuSheet } from '../components/HomeMenuSheet';
import TripSummaryScreen from './TripSummaryScreen';
import RatingScreen from './RatingScreen';
import ChatScreen from './ChatScreen';
import { Car, DriverAccount, DriverStatus, Order } from '../types';
import { haversineDistanceKm, EARTH_RADIUS_KM } from '../utils/locationUtils';
import { useDriverLocation, DriverLocation, openLocationSettings } from '../hooks/useDriverLocation';
import { useOrderManagement } from '../hooks/useOrderManagement';
import { APP_CONFIG } from '../config/appConfig';
import { getDemandZones, DemandZone, DEMAND_COLORS } from '../utils/demandZonesService';
import { L } from '../theme/layout';

// Nuevos componentes de estado
import { HomeStateOffline } from '../components/home/HomeStateOffline';
import { HomeStateOnline } from '../components/home/HomeStateOnline';
import { HomeStateRequest } from '../components/home/HomeStateRequest';
import { HomeStateTrip } from '../components/home/HomeStateTrip';
import { sendSOSAlert } from '../services/emergencyService';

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
const DriverCarMarker = memo(({ latitude, longitude, heading }: { latitude: number, longitude: number, heading?: number }) => (
  <Marker
    coordinate={{ latitude, longitude }}
    anchor={{ x: 0.5, y: 0.67 }}
    tracksViewChanges={true}
  >
    <View style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'flex-start', backgroundColor: 'transparent', paddingTop: 2 }}>
      {/* Contenedor del pin unificado con elevación y amplios márgenes laterales para evitar recortes de sombra */}
      <View style={{ alignItems: 'center', justifyContent: 'flex-start', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 3, shadowOffset: { width: 0, height: 1.5 }, elevation: 4 }}>
        {/* Círculo */}
        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: '#0f172a', borderWidth: 1.5, borderColor: '#fbbf24', justifyContent: 'center', alignItems: 'center' }}>
          <Text style={{ fontSize: 8, fontWeight: '900', color: '#fbbf24', letterSpacing: 0.2, lineHeight: 9 }}>GO</Text>
          <MaterialCommunityIcon name="crown" size={7} color="#fbbf24" style={{ marginTop: -1 }} />
        </View>
        {/* Puntero */}
        <View style={{ width: 0, height: 0, backgroundColor: 'transparent', borderStyle: 'solid', borderLeftWidth: 3, borderRightWidth: 3, borderTopWidth: 4.5, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: '#fbbf24', alignSelf: 'center', marginTop: -0.5 }} />
      </View>
    </View>
  </Marker>
), (prev, next) => (
  prev.latitude === next.latitude &&
  prev.longitude === next.longitude &&
  prev.heading === next.heading
));


const localStyles = StyleSheet.create({
  markerContainer: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    overflow: 'visible',
  },
  haloPulse: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(251, 191, 36, 0.12)',
    borderWidth: 1.5,
    borderColor: 'rgba(251, 191, 36, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'visible',
  },
  pinWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  pinCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#0f172a',
    borderWidth: 2,
    borderColor: '#fbbf24',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  pinText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#fbbf24',
    letterSpacing: 0.5,
    lineHeight: 11,
  },
  crownIcon: {
    marginTop: 0,
  },
  pinPointer: {
    width: 0,
    height: 0,
    backgroundColor: 'transparent',
    borderStyle: 'solid',
    borderLeftWidth: 4,
    borderRightWidth: 4,
    borderTopWidth: 5,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#fbbf24',
    alignSelf: 'center',
    marginTop: -1,
  },
  driverCarMarker: {
    backgroundColor: '#1C1C1E',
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
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';

export default function HomeScreen({ onSwitchAccount, onOpenDrawer }: { onSwitchAccount: () => Promise<void> | void; onOpenDrawer?: () => void }) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const { driverAccount: user, car, setCar, photoUrl, lastLocation } = useDriverStore();
  const isConnected = useOfflineQueueStore(state => state.isConnected);
  const mapRef = useRef<MapView | null>(null);
  const goPowerAnim = useRef(new Animated.Value(0)).current;
  const previewFittedOrderIdRef = useRef<string | null>(null);
  const lastNavigationSyncRef = useRef<number>(0);
  const isTogglingRef = useRef(false);

  // ── Sweep animation — ventana deslizante sobre coordenadas reales (iOS + Android) ──
  const [previewRouteCoords, setPreviewRouteCoords] = useState<{ latitude: number; longitude: number }[]>([]);
  const [sweepCoords, setSweepCoords] = useState<{ latitude: number; longitude: number }[]>([]);
  const sweepIndexRef = useRef(0);
  const sweepIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const {
    currentLocation,
    hasLocationPermission,
    locationPermissionDenied,
    showLocationDisclosure,
    handleAcceptLocationDisclosure,
    handleDeclineLocationDisclosure,
  } = useDriverLocation(car, setCar, mapRef as any, user?.userId);

  const [travelInfo, setTravelInfo] = useState<TravelInfo>({});
  const [navigationInstruction, setNavigationInstruction] = useState<NavigationInstruction>({});
  const [loadingCar, setLoadingCar] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [isCancelModalVisible, setIsCancelModalVisible] = useState(false);
  const [chatOrderId, setChatOrderId] = useState<string | null>(null);
  const [showRatingScreen, setShowRatingScreen] = useState(false);
  const earningsMultiplier = user?.earningsMultiplier ?? 1;

  // ─── Demand zones (heatmap) ────────────────────────────────────────────────
  const [demandZones, setDemandZones] = useState<DemandZone[]>([]);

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
    markOrderArrived,
    markOrderCompleted,
    completedOrder,
    finishCompletedFlow,
    handleCancelTrip,
  } = useOrderManagement({
    car,
    setCar,
    earningsMultiplier,
    vehicleTier: user?.vehicleTier,
    travelInfoDistance: travelInfo.distance,
    clearTravelInfo: () => setTravelInfo({}),
    driverLocation: currentLocation ?? null,
    driverId: user?.userId,           // UUID de Cognito = driverId del backend REST
  });

  // ─── Cierre automático de modales si el viaje activo es cancelado externamente ───
  useEffect(() => {
    if (!activeOrder) {
      setChatOrderId(prev => (prev && !prev.startsWith('support-') ? null : prev));
      setIsCancelModalVisible(false);
    }
  }, [activeOrder]);

  const handleTriggerSOS = useCallback(async () => {
    if (!user) return;
    try {
      console.log('[HomeScreen] Dispatching E2E SOS Alert...');
      await sendSOSAlert({
        driverUserId: user.userId,
        driverName: `${user.firstName} ${user.lastName}`.trim() || 'Conductor',
        providerId: user.userId,
        orderId: activeOrder?.id || null,
        lat: currentLocation?.latitude || null,
        lng: currentLocation?.longitude || null,
      });
      Alert.alert(
        "Alerta de Emergencia",
        "Se ha enviado tu ubicación y datos de emergencia en tiempo real al equipo de seguridad de GO DELUXE. Te contactaremos de inmediato."
      );
    } catch (e) {
      console.error("[HomeScreen] Failed to send SOS alert:", e);
      Alert.alert(
        "Error de red",
        "No se pudo enviar la alerta digital a soporte, pero por favor continúa con tu llamada telefónica al 911."
      );
    }
  }, [user, activeOrder?.id, currentLocation]);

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
    const order = ordersQueue[0];
    if (!order) return null;
    let pickupDist = 0;
    if (effectiveCurrentLocation && order.originLatitude && order.originLongitude) {
      pickupDist = haversineDistanceKm(
        effectiveCurrentLocation.latitude,
        effectiveCurrentLocation.longitude,
        order.originLatitude,
        order.originLongitude,
      );
    }
    const pickupEta = Math.ceil((pickupDist / APP_CONFIG.LOCATION.AVG_DRIVE_KMH) * 60) || 1;

    let tripDist = 0;
    if (order.originLatitude && order.originLongitude && order.destLatitude && order.destLongitude) {
      tripDist = haversineDistanceKm(
        order.originLatitude,
        order.originLongitude,
        order.destLatitude,
        order.destLongitude,
      );
    }
    const tripEta = Math.ceil((tripDist / APP_CONFIG.LOCATION.AVG_DRIVE_KMH) * 60) || 1;

    return {
      order,
      pickupDistanceKm: pickupDist,
      pickupEtaMinutes: pickupEta,
      tripDistanceKm: tripDist,
      tripEtaMinutes: tripEta,
      totalDistanceKm: pickupDist + tripDist,
      totalEtaMinutes: pickupEta + tripEta,
    };
  }, [ordersQueue, effectiveCurrentLocation]);

  // Solo pasamos initialRegion al MapView cuando ya tenemos la ubicación GPS real o cacheada.
  // 1. Prioridad: lastLocation (Memoria persistente - Uber Style - Instantáneo)
  // 2. Fallback: effectiveCurrentLocation (GPS en vivo)
  // 3. Fallback final: DEFAULT_REGION (Tepic) para evitar que el mapa arranque desde el espacio
  const mapInitialRegion = useMemo<Region>(() => {
    const loc = lastLocation || effectiveCurrentLocation;
    const baseLoc = loc || APP_CONFIG.LOCATION.DEFAULT_REGION;

    return {
      latitude: baseLoc.latitude,
      longitude: baseLoc.longitude,
      latitudeDelta: 0.03,
      longitudeDelta: 0.03,
    };
  }, []); // solo al montar

  const uiState = useMemo<HomeUIState>(() => {
    if (activeOrder) return 'TRIP';
    if (showPopup) return 'REQUEST';
    if (isOnline) return 'ONLINE';
    return 'OFFLINE';
  }, [activeOrder, showPopup, isOnline]);

  // ─── Bootstrap: Sincronizar órdenes abiertas al entrar ────────────────────
  useEffect(() => {
    if (!car) {
      setLoadingCar(false);
      return;
    }

    (async () => {
      setLoadingCar(true);
      try {
        await bootstrapOpenOrders(car);
      } finally {
        setLoadingCar(false);
      }
    })();
  }, [car?.id]); // Solo se ejecuta al cargar el coche por primera vez o cambiar de vehículo

  // Cargar zonas de demanda al ponerse online (caché TTL 5min → casi sin costo)
  useEffect(() => {
    if (!isOnline) return;
    getDemandZones(user?.city).then(setDemandZones).catch(() => { });
  }, [isOnline, user?.city]);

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
        latitude: Number(activeOrder.originLatitude.toFixed(4)),
        longitude: Number(activeOrder.originLongitude.toFixed(4)),
      };
    }
    return {
      latitude: Number(activeOrder.destLatitude.toFixed(4)),
      longitude: Number(activeOrder.destLongitude.toFixed(4)),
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
        latitude: Number(activeOrder.originLatitude.toFixed(4)),
        longitude: Number(activeOrder.originLongitude.toFixed(4))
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
      latitude: previewOrder.originLatitude,
      longitude: previewOrder.originLongitude,
    };
  }, [previewOrder]);

  const previewDestinationLocation = useMemo(() => {
    if (!previewOrder) return null;
    return {
      latitude: previewOrder.destLatitude,
      longitude: previewOrder.destLongitude,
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

  // ── Sweep: ventana deslizante sobre las coordenadas reales de la ruta ──────────
  // Funciona en iOS y Android (no depende de lineDashPhase que es solo iOS).
  useEffect(() => {
    if (sweepIntervalRef.current) {
      clearInterval(sweepIntervalRef.current);
      sweepIntervalRef.current = null;
    }

    if (!shouldShowPreview || previewRouteCoords.length < 3) {
      setSweepCoords([]);
      sweepIndexRef.current = 0;
      return;
    }

    const N = previewRouteCoords.length;
    // Ventana = 25% de la ruta; avanza de 2 en 2 puntos cada frame.
    const WINDOW = Math.max(4, Math.ceil(N * 0.25));
    const STEP = 2;
    const FRAME_MS = 50; // ~20fps, suave sin saturar el bridge

    sweepIndexRef.current = 0;

    sweepIntervalRef.current = setInterval(() => {
      const start = sweepIndexRef.current;
      const end = Math.min(start + WINDOW, N);
      setSweepCoords(previewRouteCoords.slice(start, end));
      sweepIndexRef.current += STEP;
      if (sweepIndexRef.current >= N) sweepIndexRef.current = 0;
    }, FRAME_MS);

    return () => {
      if (sweepIntervalRef.current) {
        clearInterval(sweepIntervalRef.current);
        sweepIntervalRef.current = null;
      }
      setSweepCoords([]);
    };
  }, [shouldShowPreview, previewRouteCoords]);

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

    /* Automatización desactivada para dar control manual al conductor y evitar saltos de estado */
    /*
    if (driverStatus === 'PICKING_UP_CLIENT' && result.distance <= APP_CONFIG.LOCATION.NEAR_THRESHOLD_KM) {
      markOrderStarted();
    }
    */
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
  const activeRiderLabel = activeOrder?.userId || t('home.clientFallback');
  const completeRideLabel = t('home.completeRide', { rideType: activeOrder?.type?.toUpperCase() || 'RIDE' });
  const isGoDisabled = isTogglingAvailability || loadingCar;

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
    } catch (error) {
      console.warn('Error switching account', error);
    }
  }, [closeMainMenu, onSwitchAccount]);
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

  const handleCenterMap = useCallback(() => {
    if (currentLocation && mapRef.current) {
      mapRef.current.animateToRegion({
        latitude: currentLocation.latitude,
        longitude: currentLocation.longitude,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      }, 500);
    }
  }, [currentLocation]);

  const handleNavigate = useCallback(() => {
    if (!activeOrder) return;
    const lat = driverStatus === 'PICKING_UP_CLIENT' ? activeOrder.originLatitude : activeOrder.destLatitude;
    const lng = driverStatus === 'PICKING_UP_CLIENT' ? activeOrder.originLongitude : activeOrder.destLongitude;
    const url = Platform.select({
      ios: `maps:0,0?q=${lat},${lng}`,
      android: `geo:0,0?q=${lat},${lng}`,
    });
    if (url) Linking.openURL(url);
  }, [activeOrder, driverStatus]);

  if (showRatingScreen && completedOrder) {
    return (
      <RatingScreen
        riderName={completedOrder.passengerUsername || 'Usuario'}
        onSubmit={(score, comment) => {
          // Enviar calificación en background sin bloquear la transición de pantalla
          updateOrderData({
            id: completedOrder.id,
            passengerRating: score,
            passengerComment: comment || null,
            passengerReviewedAt: new Date().toISOString(),
          }).catch((e) => {
            console.warn('Error enviando calificación del pasajero:', e);
          });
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
        showsUserLocation={false}
        followsUserLocation={false}
        showsMyLocationButton={false}
        initialRegion={mapInitialRegion}
        zoomEnabled={true}
        scrollEnabled={true}
        pitchEnabled={true}
        rotateEnabled={true}
        zoomTapEnabled={true}
      >
        {effectiveCurrentLocation && (
          <DriverCarMarker
            latitude={effectiveCurrentLocation.latitude}
            longitude={effectiveCurrentLocation.longitude}
            heading={effectiveCurrentLocation.heading ?? 0}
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
            {/* Trayecto conductor → recogida: línea fina punteada discreta */}
            <MapViewDirections
              origin={previewOriginLocation!}
              destination={previewPickupLocation!}
              apikey={GOOGLE_MAPS_API_KEY}
              language={mapDirectionsLanguage}
              strokeWidth={4}
              strokeColor="#4B5563" // Gris oscuro
              lineCap="round"
              lineJoin="round"
              resetOnChange={false}
              onError={(errorMessage) => console.warn('Preview to pickup directions error', errorMessage)}
            />
          </>
        )}

        {canPreviewTrip && (
          <>
            {/* Track base: línea sólida gruesa oscura (estilo Uber) */}
            <MapViewDirections
              origin={previewPickupLocation!}
              destination={previewDestinationLocation!}
              apikey={GOOGLE_MAPS_API_KEY}
              language={mapDirectionsLanguage}
              strokeWidth={7}
              strokeColor="#1C1C1E"
              lineCap="round"
              lineJoin="round"
              onReady={(result) => {
                if (result.coordinates && result.coordinates.length > 2) {
                  setPreviewRouteCoords(result.coordinates);
                }
              }}
              onError={(errorMessage) => console.warn('Preview destination directions error', errorMessage)}
            />
            {/* Barra de luz deslizante (ventana de coords) — funciona en iOS + Android */}
            {sweepCoords.length >= 2 && (
              <Polyline
                coordinates={sweepCoords}
                strokeWidth={7}
                strokeColor="rgba(255, 255, 255, 0.92)"
                lineCap="round"
                lineJoin="round"
              />
            )}
          </>
        )}

        {activeOrder && driverStatus !== 'STARTED' && (
          <Marker
            coordinate={{
              latitude: activeOrder.originLatitude,
              longitude: activeOrder.originLongitude,
            }}
            pinColor="#ffb300"
            title={t('home.pickup')}
            tracksViewChanges={false}
          />
        )}
        {activeOrder && driverStatus !== 'PICKING_UP_CLIENT' && (
          <Marker
            coordinate={{
              latitude: activeOrder.destLatitude,
              longitude: activeOrder.destLongitude,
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

        {/* Header persistente (Botón Menú) - Solo en ONLINE, en TRIP está integrado en el banner */}
        {uiState === 'ONLINE' && (
          <View style={styles.topRow}>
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
            onConnect={toggleAvailability}
            onOpenMenu={onOpenDrawer}
            loading={isGoDisabled}
          />
        )}

        {uiState === 'ONLINE' && (
          <HomeStateOnline
            onDisconnect={toggleAvailability}
            loading={isTogglingAvailability}
            onCenterMap={handleCenterMap}
            onOpenSupportChat={() => setChatOrderId(`support-${user?.userId}`)}
            onTriggerSOS={handleTriggerSOS}
          />
        )}

        {uiState === 'REQUEST' && popupMetrics && (
          <HomeStateRequest
            key={ordersQueue[0]?.id}
            order={ordersQueue[0]}
            pickupDistanceKm={popupMetrics.pickupDistanceKm}
            pickupEtaMinutes={popupMetrics.pickupEtaMinutes}
            tripDistanceKm={popupMetrics.tripDistanceKm}
            tripEtaMinutes={popupMetrics.tripEtaMinutes}
            totalDistanceKm={popupMetrics.totalDistanceKm}
            totalEtaMinutes={popupMetrics.totalEtaMinutes}
            onAccept={handleAccept}
            onDecline={handleDecline}
          />
        )}

        {uiState === 'TRIP' && activeOrder && (
          <HomeStateTrip
            order={activeOrder}
            status={driverStatus}
            instructionTitle={instructionTitle}
            instructionDistance={instructionDistance}
            instructionIcon={instructionIcon}
            onArrived={markOrderArrived}
            onStart={markOrderStarted}
            onComplete={markOrderCompleted}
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

      <CancelTripModal
        visible={isCancelModalVisible}
        onConfirm={handleConfirmCancel}
        onDismiss={() => setIsCancelModalVisible(false)}
        phase={driverStatus === 'ARRIVED' ? 'atPickup' : 'beforePickup'}
      />

      <Modal visible={Boolean(user?.isBlocked)} transparent animationType="fade">
        <View style={styles.blockedOverlay}>
          <View style={styles.blockedCard}>
            <View style={styles.blockedIcon}>
              <Icon name="lock-closed-outline" size={30} color="#FFFFFF" />
            </View>
            <Text style={styles.blockedTitle}>Cuenta restringida</Text>
            <Text style={styles.blockedText}>
              Tu balance de comisiones en efectivo superó el límite permitido. Regulariza tu cuenta para volver a recibir viajes.
            </Text>
            <TouchableOpacity style={styles.blockedButton} activeOpacity={0.85}>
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

      {/* Prominent Location Disclosure Modal (Google Play Compliance) */}
      <Modal
        visible={showLocationDisclosure}
        transparent
        animationType="fade"
      >
        <View style={styles.disclosureOverlay}>
          <View style={styles.disclosureCard}>
            <View style={styles.disclosureIconContainer}>
              <Icon name="location" size={36} color="#fbbf24" />
            </View>
            
            <Text style={styles.disclosureTitle}>
              Uso de tu ubicación
            </Text>
            
            <Text style={styles.disclosureText}>
              <Text style={{ fontWeight: '700', color: '#1c1c1e' }}>GO DELUXE</Text> recopila datos de tu ubicación en tiempo real, incluso cuando la aplicación está cerrada o no está en uso, con el fin de:
            </Text>

            <View style={styles.disclosureList}>
              <View style={styles.disclosureItem}>
                <Icon name="car-outline" size={18} color="#fbbf24" />
                <Text style={styles.disclosureItemText}>
                  Asignar y sugerir viajes cerca de tu ubicación exacta.
                </Text>
              </View>
              <View style={styles.disclosureItem}>
                <Icon name="shield-checkmark-outline" size={18} color="#fbbf24" />
                <Text style={styles.disclosureItemText}>
                  Garantizar tu seguridad durante la ruta (soporte y alerta SOS).
                </Text>
              </View>
              <View style={styles.disclosureItem}>
                <Icon name="cash-outline" size={18} color="#fbbf24" />
                <Text style={styles.disclosureItemText}>
                  Calcular tarifas de viaje exactas basadas en la distancia recorrida.
                </Text>
              </View>
            </View>

            <Text style={styles.disclosureFooter}>
              Puedes revocar este permiso en cualquier momento desde los ajustes del sistema.
            </Text>

            <View style={styles.disclosureBtnRow}>
              <TouchableOpacity
                style={[styles.disclosureBtn, styles.disclosureBtnAccept]}
                onPress={handleAcceptLocationDisclosure}
                activeOpacity={0.7}
              >
                <Text style={styles.disclosureBtnAcceptText}>Permitir Acceso al GPS</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.disclosureBtn, styles.disclosureBtnDecline]}
                onPress={handleDeclineLocationDisclosure}
                activeOpacity={0.7}
              >
                <Text style={styles.disclosureBtnDeclineText}>Quizás más tarde</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </GestureHandlerRootView>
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
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(251, 191, 36, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  disclosureTitle: {
    color: '#1C1C1E',
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 12,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  disclosureText: {
    color: '#636366',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 16,
  },
  disclosureList: {
    width: '100%',
    gap: 12,
    marginBottom: 20,
    backgroundColor: '#F8F9FA',
    padding: 16,
    borderRadius: 16,
  },
  disclosureItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  disclosureItemText: {
    flex: 1,
    color: '#1C1C1E',
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  disclosureFooter: {
    color: '#8E8E93',
    fontSize: 11,
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 16,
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
  topRow: {
    marginTop: 14,
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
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
