import React, { useState, useCallback } from 'react';
import { View, TouchableOpacity, Text, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DestinationSearch from '../DestinationSearch';
import SearchResults from '../SearchResults';
import HomeScreen from '../HomeScreen';
import Sidebar from '../../components/Sidebar';
import { useAuthStore } from '../../store/useAuthStore';
import { useUserLocation } from '../../hooks/useUserLocation';
import { reverseGeocode } from '../../services/locationService';
import styles from './styles';

/** @typedef {'home' | 'searching' | 'results'} FlowStep */

/**
 * RideBookingFlow — Layered Screen pattern.
 *
 * ARQUITECTURA:
 *   ┌────────────────────────────────────────┐
 *   │  SearchResults (overlay, absoluteFill)        │
 *   ├────────────────────────────────────────┤
 *   │  DestinationSearch (overlay, absoluteFill)    │
 *   ├────────────────────────────────────────┤
 *   │  HomeScreen + MapView (BASE, siempre visible) │  ← NUNCA se oculta
 *   └────────────────────────────────────────┘
 *
 * HomeScreen/MapView es la capa base PERMANENTE — siempre opacity:1.
 * Las pantallas superiores se apilan encima y se ocultan con opacity:0
 * cuando no están activas. Así el mapa es visible en todo momento,
 * incluyendo durante las transiciones — cero fondo negro.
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

  const insets = useSafeAreaInsets();

  const user = useAuthStore((s) => s.user);
  const { userLocation } = useUserLocation();

  const handleOpenSidebar = useCallback(() => setIsSidebarOpen(true), []);
  const handleCloseSidebar = useCallback(() => setIsSidebarOpen(false), []);

  const handleGoToSearch = useCallback(() => {
    setStep('searching');
  }, []);

  // actionId: 'map' | 'city' | 'saved', activeField: 'origin' | 'destination'
  const handleQuickAction = useCallback((actionId, activeField) => {
    if (actionId === 'map') {
      // Store which field is being marked and make overlay transparent to taps
      setMarkMode(activeField || 'destination');
    }
  }, []);

  const handleHomeSelectPlace = useCallback((type, coords) => {
    if (type === 'origin') setOriginCoords(coords);
    else setDestinationCoords(coords);
    if ((type === 'origin' && destinationCoords) || (type === 'destination' && originCoords)) {
      setStep('results');
    } else {
      setStep('searching');
    }
  }, [originCoords, destinationCoords]);

  const handleBackToHome = useCallback(() => {
    setOriginCoords(null);
    setDestinationCoords(null);
    setMarkMode(null);
    setPendingMapMark(null);
    setStep('home');
  }, []);

  const handleSearchComplete = useCallback((origin, destination) => {
    setOriginCoords(origin);
    setDestinationCoords(destination);
    setMarkMode(null);
    setPendingMapMark(null);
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

  return (
    <View style={styles.container}>
      {/* CAPA BASE: HomeScreen + MapView — SIEMPRE visible, nunca se oculta.
          El mapa está presente debajo de cualquier pantalla superior. */}
      <View style={styles.baseScreen}>
        <HomeScreen
          onSearchPress={handleGoToSearch}
          origin={originCoords}
          destination={destinationCoords}
          showRoute={!!(originCoords && destinationCoords)}
          onMapPress={handleMapPress}
          onSelectPlace={handleHomeSelectPlace}
        />
      </View>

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

      {/* OVERLAY: DestinationSearch — encima del mapa, oculto cuando inactivo o en markMode */}
      {(step === 'searching' || step === 'results' || originCoords !== null) && (
        <View
          style={[styles.overlayScreen, (step !== 'searching' || markMode) && styles.hidden]}
          pointerEvents={markMode || step !== 'searching' ? 'none' : 'auto'}
        >
          <DestinationSearch
            onSearchComplete={handleSearchComplete}
            onBack={handleBackToHome}
            onQuickAction={handleQuickAction}
            mapMark={pendingMapMark}
            onCancelMark={() => { setMarkMode(null); setPendingMapMark(null); }}
          />
        </View>
      )}

      {/* OVERLAY: SearchResults — encima del mapa, oculto cuando inactivo */}
      {originCoords && destinationCoords && (
        <View
          style={[styles.overlayScreen, step !== 'results' && styles.hidden]}
          pointerEvents={step !== 'results' ? 'none' : 'auto'}
        >
          <SearchResults
            origin={originCoords}
            destination={destinationCoords}
            onBack={handleBackToHome}
          />
        </View>
      )}

      {/* Pasar onMapPress a HomeScreen para manejar marcar en mapa */}

      {/* Banner cuando markMode está activo o está geocodificando — toca el mapa para marcar */}
      {(markMode || isReverseGeocoding) && (
        <View style={[styles.markBanner, { paddingTop: insets.top + 20 }]} pointerEvents="box-none">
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
        </View>
      )}

      {/* Sidebar estilo Uber — encima de todo, z-index manejado internamente */}
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={handleCloseSidebar}
        user={user}
      />
    </View>
  );
};

export default RideBookingFlow;

