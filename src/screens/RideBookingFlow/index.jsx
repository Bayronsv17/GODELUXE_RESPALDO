import React, { useState, useCallback, useEffect } from 'react';
import { Alert, View, TouchableOpacity, Text, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import DestinationSearch from '../DestinationSearch';
import SearchResults from '../SearchResults';
import HomeScreen from '../HomeScreen';
import DriverSearchScreen from '../DriverSearchScreen';
import ActiveTripScreen from '../ActiveTripScreen';
import ServiceHistoryScreen from '../ServiceHistoryScreen';
import SettingsScreen from '../SettingsScreen';
import SecurityScreen from '../SecurityScreen';
import PaymentsScreen from '../PaymentsScreen';
import ProfileScreen from '../ProfileScreen';
import Sidebar from '../../components/Sidebar';
import ScreenTransition from '../../components/ScreenTransition';
import { useAuthStore } from '../../store/useAuthStore';
import { useUserLocation } from '../../hooks/useUserLocation';
import { reverseGeocode } from '../../services/locationService';
import { getPassengerTripPreferences } from '../../services/passengerPreferencesService';
import { createOrder, getCarById, getOrderById, getProviderByUserId } from '../../services/amplifyDataService';
import { createTrip } from '../../services/tripService';
import { linkOrderToTrip } from '../../services/tripLinkStore';
import {
  saveActiveTripSession,
  readActiveTripSession,
  clearActiveTripSession,
} from '../../services/activeTripSessionStore';
import styles from './styles';

/** @typedef {'home' | 'history' | 'settings' | 'security' | 'payments' | 'profile' | 'searching' | 'results' | 'driver_searching' | 'active_trip'} FlowStep */

/**
 * RideBookingFlow — Layered Screen pattern.
 *
 * ARQUITECTURA:
 *   ┌────────────────────────────────────────┐
 *   │  DestinationSearch (overlay animado)          │ ← transición slideUp
 *   ├────────────────────────────────────────┤
 *   │  SearchResults (overlay, absoluteFill)        │ ← se revela al salir el anterior
 *   ├────────────────────────────────────────┤
 *   │  HomeScreen + MapView (BASE, siempre visible) │  ← NUNCA se oculta
 *   └────────────────────────────────────────┘
 *
 * HomeScreen/MapView es la capa base PERMANENTE — siempre opacity:1.
 * Las pantallas superiores se apilan encima y se ocultan con opacity:0
 * cuando no están activas. Así el mapa es visible en todo momento,
 * incluyendo durante las transiciones — cero fondo negro.
 *
 * Las pantallas sin MapView (sidebar screens, DestinationSearch, banner)
 * usan ScreenTransition para animar entrada/salida. Las pantallas con
 * MapView propio (DriverSearch, ActiveTrip) NO se animan: el SurfaceView
 * de Android no respeta transformaciones del padre.
 */
const RideBookingFlow = () => {
  /** @type {[FlowStep, React.Dispatch<React.SetStateAction<FlowStep>>]} */
  const [step, setStep] = useState('home');
  const [originCoords, setOriginCoords] = useState(null);
  const [destinationCoords, setDestinationCoords] = useState(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [markMode, setMarkMode] = useState(null); // 'origin' | 'destination' | null
  // pendingMapMark is set when user taps map, consumed by DestinationSearch to fill field
  const [pendingMapMark, setPendingMapMark] = useState(null);
  const [isReverseGeocoding, setIsReverseGeocoding] = useState(false);
  const [selectedServiceType, setSelectedServiceType] = useState('Go Taxi');
  const [selectedTripPrice, setSelectedTripPrice] = useState(0);
  const [selectedTripDistanceKm, setSelectedTripDistanceKm] = useState(0);
  const [selectedTripPreferences, setSelectedTripPreferences] = useState([]);
  const [tripPlan, setTripPlan] = useState({ mode: 'now', scheduledFor: null, label: 'Ahora' });
  // Datos del viaje activo — disponibles solo durante active_trip
  const [activeTripOrderId, setActiveTripOrderId] = useState(null);
  const [activeTripDriver, setActiveTripDriver] = useState(null);
  const [activeTripPaymentIntentId, setActiveTripPaymentIntentId] = useState(null);
  const [activeTripAmountAuthorizedCents, setActiveTripAmountAuthorizedCents] = useState(null);
  const [activeTripCurrency, setActiveTripCurrency] = useState('MXN');

  const insets = useSafeAreaInsets();

  const user = useAuthStore((s) => s.user);
  const { userLocation } = useUserLocation();

  const createScheduledTrip = useCallback(async ({
    serviceType,
    price,
    distanceKm,
    preferences,
    scheduledFor,
  }) => {
    if (!originCoords || !destinationCoords) {
      throw new Error('No hay coordenadas de origen y destino para programar el viaje.');
    }

    const normalizedScheduledFor = new Date(scheduledFor).toISOString();

    const createdTrip = await createTrip({
      origin: { lat: originCoords.latitude, lng: originCoords.longitude },
      destination: { lat: destinationCoords.latitude, lng: destinationCoords.longitude },
      price,
      scheduledFor: normalizedScheduledFor,
    });

    const createdOrder = await createOrder({
      userId: user?.userId ?? user?.username ?? 'unknown',
      passengerUsername: user?.username ?? user?.userId ?? 'unknown',
      type: serviceType,
      fareTotal: price,
      distance: distanceKm,
      preferences,
      originAddress:
        originCoords.formattedAddress ?? originCoords.displayName ?? `${originCoords.latitude},${originCoords.longitude}`,
      destAddress:
        destinationCoords.formattedAddress ?? destinationCoords.displayName ?? `${destinationCoords.latitude},${destinationCoords.longitude}`,
      originDisplayName: originCoords.displayName ?? null,
      destDisplayName: destinationCoords.displayName ?? null,
      originLatitude: originCoords.latitude,
      originLongitude: originCoords.longitude,
      destLatitude: destinationCoords.latitude,
      destLongitude: destinationCoords.longitude,
      status: 'SCHEDULED',
      scheduledFor: normalizedScheduledFor,
    });

    if (createdTrip?.tripId) {
      void linkOrderToTrip(createdOrder.id, createdTrip.tripId);
    }

    return { createdOrder, createdTrip };
  }, [destinationCoords, originCoords, user]);

  useEffect(() => {
    let isMounted = true;

    const restoreActiveTrip = async () => {
      const session = await readActiveTripSession();
      if (!session || !isMounted) return;

      const applySession = () => {
        if (!isMounted) return;
        setActiveTripOrderId(session.orderId);
        setActiveTripDriver(session.driver);
        setActiveTripPaymentIntentId(session.paymentIntentId ?? null);
        setOriginCoords(session.origin);
        setDestinationCoords(session.destination);
        setSelectedTripPrice(session.tripPrice);
        setStep('active_trip');
      };

      try {
        const liveOrder = await getOrderById(session.orderId);
        const orderStatus = liveOrder?.status;

        if (orderStatus === 'COMPLETED' || orderStatus === 'CANCELLED') {
          await clearActiveTripSession();
          return;
        }

        applySession();
      } catch {
        // Backend can be temporarily unavailable after reload; keep user inside
        // active trip UX until connectivity is restored.
        applySession();
      }
    };

    void restoreActiveTrip();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleOpenSidebar = useCallback(() => setIsSidebarOpen(true), []);
  const handleCloseSidebar = useCallback(() => setIsSidebarOpen(false), []);

  const handleSidebarNavigate = useCallback((destination) => {
    if (destination === 'trips') {
      setStep('history');
      return;
    }

    if (destination === 'payments') {
      setStep('payments');
      return;
    }

    if (destination === 'settings') {
      setStep('settings');
      return;
    }

    if (destination === 'security') {
      setStep('security');
      return;
    }

    if (destination === 'profile') {
      setStep('profile');
      return;
    }

    if (destination === 'home') {
      setStep('home');
    }
  }, []);

  const handleGoToSearch = useCallback(() => {
    // Pre-cargar origen con GPS si aún no hay uno seleccionado
    if (!originCoords && userLocation) {
      const locationData = {
        latitude: userLocation.latitude,
        longitude: userLocation.longitude,
        displayName: 'Mi ubicación',
        formattedAddress: 'Tu ubicación actual',
      };
      setOriginCoords(locationData);
      setPendingMapMark({
        field: 'origin',
        coord: userLocation,
        displayName: locationData.displayName,
        formattedAddress: locationData.formattedAddress,
      });
      // Mejorar con geocodificación inversa en segundo plano
      reverseGeocode(userLocation.latitude, userLocation.longitude).then((geo) => {
        if (geo) {
          const refined = {
            latitude: userLocation.latitude,
            longitude: userLocation.longitude,
            displayName: geo.displayName ?? 'Mi ubicación',
            formattedAddress: geo.formattedAddress ?? 'Tu ubicación actual',
          };
          setOriginCoords(refined);
          setPendingMapMark({
            field: 'origin',
            coord: userLocation,
            displayName: refined.displayName,
            formattedAddress: refined.formattedAddress,
          });
        }
      });
    }
    setStep('searching');
  }, [originCoords, userLocation]);

  // actionId: 'map' | 'city' | 'saved', activeField: 'origin' | 'destination'
  const handleQuickAction = useCallback((actionId, activeField) => {
    if (actionId === 'map') {
      // Store which field is being marked and make overlay transparent to taps
      setMarkMode(activeField || 'destination');
    }
  }, []);

  const handleHomeSelectPlace = useCallback((type, coords) => {
    if (!coords) return;

    if (type === 'origin') {
      setOriginCoords(coords);
    } else {
      setDestinationCoords(coords);

      if (!originCoords && userLocation) {
        setOriginCoords({
          latitude: userLocation.latitude,
          longitude: userLocation.longitude,
          displayName: 'Mi ubicación',
          formattedAddress: 'Ubicación actual',
        });
      }
    }

    setPendingMapMark({
      field: type,
      coord: { latitude: coords.latitude, longitude: coords.longitude },
      displayName: coords.displayName,
      formattedAddress: coords.formattedAddress,
    });

    // Abrimos DestinationSearch para que el usuario vea el campo prellenado
    // y pueda completar/confirmar el otro punto del viaje.
    setStep('searching');
  }, [originCoords, userLocation]);

  const handleScheduledRideReady = useCallback((ride) => {
    setOriginCoords({
      latitude: ride.originLatitude,
      longitude: ride.originLongitude,
      displayName: ride.originAddress,
      formattedAddress: ride.originAddress,
    });
    setDestinationCoords({
      latitude: ride.destLatitude,
      longitude: ride.destLongitude,
      displayName: ride.destAddress,
      formattedAddress: ride.destAddress,
    });
    setSelectedServiceType(ride.type);
    setSelectedTripPrice(ride.fareTotal);
    setStep('driver_searching');
  }, []);

  const handleViewAcceptedTrip = useCallback(async (ride) => {
    setOriginCoords({
      latitude: ride.originLatitude,
      longitude: ride.originLongitude,
      displayName: ride.originAddress,
      formattedAddress: ride.originAddress,
    });
    setDestinationCoords({
      latitude: ride.destLatitude,
      longitude: ride.destLongitude,
      displayName: ride.destAddress,
      formattedAddress: ride.destAddress,
    });
    setSelectedTripPrice(ride.fareTotal);
    setActiveTripOrderId(ride.orderId);

    try {
      const carData = ride.carId ? await getCarById(ride.carId) : null;
      const driverUserId = carData?.userId;
      const providerDataRaw = driverUserId ? await getProviderByUserId(driverUserId) : null;
      // Validar relación Order.carId → Car.userId → Provider.id y consistencia Provider.userId === Car.userId
      const providerData = providerDataRaw && providerDataRaw.userId === driverUserId ? providerDataRaw : null;
      if (providerDataRaw && providerDataRaw.userId !== driverUserId) {
        console.warn('[RideBookingFlow] Inconsistencia Provider.userId', providerDataRaw.userId, '!==', driverUserId);
      }
      const driverName = providerData?.username ?? carData?.user?.username ?? 'Conductor';
      const vehicleModel = providerData?.vehicleModel ?? null;
      const vehicleType = providerData?.vehicleTier ?? carData?.type ?? ride.type;
      const licensePlate = providerData?.vehiclePlate?.trim() ?? '';

      setActiveTripDriver({
        id: driverUserId ?? ride.carId ?? '',
        name: driverName,
        rating: null,
        vehicleType,
        licensePlate,
        vehicleModel,
        eta: null,
        carId: ride.carId ?? '',
      });
    } catch {
      setActiveTripDriver({
        id: ride.carId ?? '',
        name: 'Conductor',
        rating: null,
        vehicleType: ride.type,
        licensePlate: '',
        vehicleModel: null,
        eta: null,
        carId: ride.carId ?? '',
      });
    }

    setStep('active_trip');
  }, []);

  const handleBackToHome = useCallback(() => {
    void clearActiveTripSession();
    setOriginCoords(null);
    setDestinationCoords(null);
    setMarkMode(null);
    setPendingMapMark(null);
    setSelectedTripPrice(0);
    setSelectedTripDistanceKm(0);
    setSelectedTripPreferences([]);
    setTripPlan({ mode: 'now', scheduledFor: null, label: 'Ahora' });
    setActiveTripOrderId(null);
    setActiveTripDriver(null);
    setActiveTripPaymentIntentId(null);
    setStep('home');
  }, []);

  /** Usuario presó "Confirmar" en SearchResults → inicia búsqueda de conductor */
  const handleConfirmRide = useCallback(async (selection) => {
    const serviceType = selection?.serviceType ?? 'Go Taxi';
    const price = Number(selection?.price ?? 0);
    const distanceKm = Number(selection?.distanceKm ?? 0);
    const persistedPreferences = await getPassengerTripPreferences();
    const selectedPreferences = Array.isArray(selection?.preferences)
      ? selection.preferences
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .filter(Boolean)
      : [];
    const uiManagedPreferenceCodes = new Set(['music_request', 'cold_ac', 'luggage_space']);

    const mergedPreferences = Array.from(
      new Set([
        ...persistedPreferences.filter((code) => !uiManagedPreferenceCodes.has(code)),
        ...selectedPreferences,
      ]),
    );
    const nextTripPlan = selection?.tripPlan ?? tripPlan;

    const paymentIntentId = selection?.paymentIntentId ?? null;
    const amountAuthorizedCents = selection?.amountAuthorizedCents ?? null;
    const currency = selection?.currency ?? 'MXN';

    setSelectedServiceType(serviceType);
    setSelectedTripPrice(price);
    setSelectedTripDistanceKm(distanceKm);
    setSelectedTripPreferences(mergedPreferences);
    if (paymentIntentId) setActiveTripPaymentIntentId(paymentIntentId);
    if (amountAuthorizedCents) setActiveTripAmountAuthorizedCents(amountAuthorizedCents);
    if (currency) setActiveTripCurrency(currency);

    if (nextTripPlan?.mode === 'scheduled' && nextTripPlan?.scheduledFor) {
      try {
        await createScheduledTrip({
          serviceType,
          price,
          distanceKm,
          preferences: mergedPreferences,
          scheduledFor: nextTripPlan.scheduledFor,
        });
        setTripPlan(nextTripPlan);
        Alert.alert(
          'Viaje programado',
          `Tu viaje quedó programado para ${nextTripPlan.label}.`,
          [{ text: 'Entendido' }],
        );
        setOriginCoords(null);
        setDestinationCoords(null);
        setPendingMapMark(null);
        setMarkMode(null);
        setSelectedTripPrice(0);
        setSelectedTripDistanceKm(0);
        setSelectedTripPreferences([]);
        setStep('home');
      } catch (error) {
        const message = error instanceof Error ? error.message : 'No se pudo programar el viaje.';
        Alert.alert('No se pudo programar', message);
      }
      return;
    }

    setStep('driver_searching');
  }, [createScheduledTrip, tripPlan]);

  /** Conductor encontrado y viaje creado → ir a seguimiento activo */
  const handleTripCreated = useCallback((orderId, driver, agreedFare = null, paymentSummary = null) => {
    const nextTripPrice =
      typeof agreedFare === 'number' && Number.isFinite(agreedFare) && agreedFare > 0
        ? agreedFare
        : selectedTripPrice;

    setActiveTripOrderId(orderId);
    setActiveTripDriver(driver);
    if (nextTripPrice !== selectedTripPrice) {
      setSelectedTripPrice(nextTripPrice);
    }

    void saveActiveTripSession({
      orderId,
      driver,
      origin: originCoords,
      destination: destinationCoords,
      tripPrice: nextTripPrice,
      paymentIntentId: activeTripPaymentIntentId,
      paymentProvider: paymentSummary?.provider ?? 'CASH',
      paymentMethodLabel: paymentSummary?.label ?? 'Efectivo',
      paymentMethodId: paymentSummary?.methodId ?? null,
      paymentAmountCents: paymentSummary?.amountCents ?? Math.round(nextTripPrice * 100),
      savedAt: new Date().toISOString(),
    });

    setStep('active_trip');
  }, [activeTripPaymentIntentId, destinationCoords, originCoords, selectedTripPrice]);

  /** Viaje finalizado o cancelado desde ActiveTripScreen → limpiar y volver al home */
  const handleTripFinished = useCallback(() => {
    void clearActiveTripSession();
    setActiveTripOrderId(null);
    setActiveTripDriver(null);
    setActiveTripPaymentIntentId(null);
    setOriginCoords(null);
    setDestinationCoords(null);
    setPendingMapMark(null);
    setSelectedTripPrice(0);
    setSelectedTripDistanceKm(0);
    setSelectedTripPreferences([]);
    setTripPlan({ mode: 'now', scheduledFor: null, label: 'Ahora' });
    setStep('home');
  }, []);

  /** Usuario canceló la búsqueda → volver a SearchResults */
  const handleCancelDriverSearch = useCallback(() => {
    void clearActiveTripSession();
    setActiveTripOrderId(null);
    setActiveTripDriver(null);
    setActiveTripPaymentIntentId(null);
    setOriginCoords(null);
    setDestinationCoords(null);
    setPendingMapMark(null);
    setMarkMode(null);
    setSelectedTripPrice(0);
    setSelectedTripDistanceKm(0);
    setSelectedTripPreferences([]);
    setTripPlan({ mode: 'now', scheduledFor: null, label: 'Ahora' });
    setStep('home');
  }, []);

  const handleSearchComplete = useCallback((origin, destination, nextTripPlan = null) => {
    setOriginCoords(origin);
    setDestinationCoords(destination);
    setMarkMode(null);
    setPendingMapMark(null);
    if (nextTripPlan) {
      setTripPlan(nextTripPlan);
    }
    setStep('results');
  }, []);

  const handleSelectHistoricalTrip = useCallback((trip) => {
    setOriginCoords({
      latitude: trip.originCoords.latitude,
      longitude: trip.originCoords.longitude,
      displayName: trip.originCoords.displayName,
      formattedAddress: trip.originCoords.formattedAddress,
    });
    setDestinationCoords({
      latitude: trip.destCoords.latitude,
      longitude: trip.destCoords.longitude,
      displayName: trip.destCoords.displayName,
      formattedAddress: trip.destCoords.formattedAddress,
    });
    setPendingMapMark(null);
    setMarkMode(null);
    setStep('results');
  }, []);

  // Called when user taps map while in markMode
  const handleMapPress = useCallback(async (coord) => {
    if (!markMode) return;
    const field = markMode;
    // Immediately clear mark mode and show geocoding state in banner
    setMarkMode(null);
    setIsReverseGeocoding(true);

    let displayName = 'Coordenadas marcadas';
    let formattedAddress = `${coord.latitude.toFixed(5)}, ${coord.longitude.toFixed(5)}`;

    try {
      const geo = await reverseGeocode(coord.latitude, coord.longitude);
      if (geo) {
        displayName = geo.displayName;
        formattedAddress = geo.formattedAddress;
      }
    } catch {
      // silently use fallback values
    } finally {
      setIsReverseGeocoding(false);
    }

    const fullCoord = { latitude: coord.latitude, longitude: coord.longitude, displayName, formattedAddress };

    if (field === 'origin') {
      setOriginCoords(fullCoord);
    } else {
      setDestinationCoords(fullCoord);
      // Auto-set origin to user location if empty
      if (!originCoords && userLocation) {
        setOriginCoords({ latitude: userLocation.latitude, longitude: userLocation.longitude, displayName: 'Mi ubicación', formattedAddress: 'Tu ubicación actual' });
      }
    }
    // Signal DestinationSearch to fill the field
    setPendingMapMark({ field, coord, displayName, formattedAddress });
    // Re-open DestinationSearch so user sees updated fields (and can confirm)
    setStep('searching');
  }, [markMode, originCoords, userLocation]);

  // ── Pantalla dedicada: búsqueda de conductor ─────────────────────────────────
  if (step === 'driver_searching' && originCoords && destinationCoords) {
    const originAddress =
      originCoords.formattedAddress ??
      originCoords.displayName ??
      `${originCoords.latitude.toFixed(5)}, ${originCoords.longitude.toFixed(5)}`;
    const destAddress =
      destinationCoords.formattedAddress ??
      destinationCoords.displayName ??
      `${destinationCoords.latitude.toFixed(5)}, ${destinationCoords.longitude.toFixed(5)}`;

    return (
      <GestureHandlerRootView style={styles.container}>
        <DriverSearchScreen
          origin={originCoords}
          destination={destinationCoords}
          originAddress={originAddress}
          destAddress={destAddress}
          price={selectedTripPrice}
          distanceKm={selectedTripDistanceKm}
          preferences={selectedTripPreferences}
          serviceType={selectedServiceType}
          scheduledFor={tripPlan?.scheduledFor ?? null}
          userId={user?.userId ?? user?.username ?? 'unknown'}
          passengerUsername={user?.username ?? user?.userId ?? 'unknown'}
          onCancel={handleCancelDriverSearch}
          onTripCreated={handleTripCreated}
        />
        <Sidebar
          isOpen={isSidebarOpen}
          onClose={handleCloseSidebar}
          onNavigate={handleSidebarNavigate}
          user={user}
        />
      </GestureHandlerRootView>
    );
  }

  // ── Pantalla dedicada: viaje activo ───────────────────────────────────────
  if (step === 'active_trip' && activeTripOrderId && activeTripDriver && originCoords && destinationCoords) {
    return (
      <GestureHandlerRootView style={styles.container}>
        <ActiveTripScreen
          orderId={activeTripOrderId}
          driver={activeTripDriver}
          origin={originCoords}
          destination={destinationCoords}
          paymentIntentId={activeTripPaymentIntentId}
          tripPrice={selectedTripPrice}
          onTripFinished={handleTripFinished}
        />
        <Sidebar
          isOpen={isSidebarOpen}
          onClose={handleCloseSidebar}
          onNavigate={handleSidebarNavigate}
          user={user}
        />
      </GestureHandlerRootView>
    );
  }

  // ── Flujo de planificación: Home + overlays ────────────────────────────────
  return (
    <View style={styles.container}>
      {/* CAPA BASE: HomeScreen + MapView — SIEMPRE visible en planificación */}
      <View style={styles.baseScreen}>
          <HomeScreen
            onSearchPress={handleGoToSearch}
            origin={originCoords}
            destination={destinationCoords}
            showRoute={!!(originCoords && destinationCoords)}
            onMapPress={handleMapPress}
            onSelectPlace={handleHomeSelectPlace}
            onScheduledRideReady={handleScheduledRideReady}
            onViewAcceptedTrip={handleViewAcceptedTrip}
            showScheduledBanner={step === 'home'}
            showBottomSheet={!markMode && !isReverseGeocoding}
          />
      </View>

      <ScreenTransition visible={step === 'history'} variant="push">
        <ServiceHistoryScreen
          onBack={handleBackToHome}
          onSelectTrip={handleSelectHistoricalTrip}
        />
      </ScreenTransition>

      <ScreenTransition visible={step === 'payments'} variant="push">
        <PaymentsScreen onBack={handleBackToHome} />
      </ScreenTransition>

      <ScreenTransition visible={step === 'settings'} variant="push">
        <SettingsScreen onBack={handleBackToHome} />
      </ScreenTransition>

      <ScreenTransition visible={step === 'profile'} variant="push">
        <ProfileScreen onBack={handleBackToHome} />
      </ScreenTransition>

      <ScreenTransition visible={step === 'security'} variant="push">
        <SecurityScreen onBack={handleBackToHome} />
      </ScreenTransition>

      {/* Botón hamburger — abre el Sidebar (solo visible en step 'home') */}
      {step === 'home' && (
        <TouchableOpacity
          style={[styles.hamburgerButton, { top: insets.top + 12 }]}
          onPress={handleOpenSidebar}
          activeOpacity={0.8}
        >
          <Text style={styles.hamburgerIcon}>☰</Text>
        </TouchableOpacity>
      )}

      {/* OVERLAY: SearchResults — debajo de DestinationSearch.
          Se revela "empujando" DestinationSearch hacia afuera, sin animar
          su propio MapView (evita flicker del SurfaceView en Android). */}
      {originCoords && destinationCoords && (
        <View
          style={[styles.overlayScreen, step !== 'results' && styles.hidden]}
          pointerEvents={step !== 'results' ? 'none' : 'auto'}
        >
          <SearchResults
            origin={originCoords}
            destination={destinationCoords}
            onBack={handleBackToHome}
            onConfirmRide={handleConfirmRide}
            tripPlan={tripPlan}
            userRegion={userLocation}
          />
        </View>
      )}

      {/* OVERLAY: DestinationSearch — encima del mapa y de SearchResults.
          Se anima al entrar/salir (keepMounted para no recrear la vista ni
          perder el estado de búsqueda). Al ocultarse en markMode revela el mapa. */}
      {(step === 'searching' || step === 'results') && (
        <ScreenTransition
          visible={step === 'searching' && !markMode}
          keepMounted
          variant="slideUp"
          offset={120}
          duration={320}
        >
          <DestinationSearch
            onSearchComplete={handleSearchComplete}
            onBack={handleBackToHome}
            onQuickAction={handleQuickAction}
            mapMark={pendingMapMark}
            prefillOrigin={originCoords}
            prefillDestination={destinationCoords}
            initialTripPlan={tripPlan}
            searchAnchor={userLocation}
            onCancelMark={() => { setMarkMode(null); setPendingMapMark(null); }}
          />
        </ScreenTransition>
      )}

      {/* Pasar onMapPress a HomeScreen para manejar marcar en mapa */}

      {/* Banner cuando markMode está activo o está geocodificando — toca el mapa para marcar */}
      <ScreenTransition
        visible={markMode || isReverseGeocoding}
        variant="fade"
        duration={200}
        pointerEvents="box-none"
        style={[styles.markBanner, { paddingTop: insets.top + 20 }]}
      >
        <View style={styles.markBannerInner} pointerEvents="auto">
          {isReverseGeocoding ? (
            <>
              <ActivityIndicator size="small" color="#fff" />
              <Text style={styles.markBannerText}>Obteniendo dirección...</Text>
            </>
          ) : (
            <>
              <Text style={styles.markBannerText}>
                Toca el mapa para marcar {markMode === 'origin' ? 'el origen' : 'el destino'}
              </Text>
              <TouchableOpacity
                onPress={() => { setMarkMode(null); setStep('searching'); }}
                style={styles.markBannerCancel}
              >
                <Text style={styles.markBannerCancelText}>Cancelar</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </ScreenTransition>

      {/* Sidebar estilo Uber — encima de todo, z-index manejado internamente */}
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={handleCloseSidebar}
        onNavigate={handleSidebarNavigate}
        user={user}
      />
    </View>
  );
};

export default RideBookingFlow;

