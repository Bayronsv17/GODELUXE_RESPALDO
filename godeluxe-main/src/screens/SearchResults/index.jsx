import React, { useRef, useMemo, useState, useCallback } from 'react';
import { View, useWindowDimensions, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, interpolate, Extrapolate, useSharedValue } from 'react-native-reanimated';
import BottomSheet from '@gorhom/bottom-sheet';
import UberTypes from '../../components/UberTypes';
import HomeMap from '../../components/HomeMap';
import Header from '../../components/Header';
import { createOrder } from '../../services/amplifyDataService';
import { useAuthStore } from '../../store/useAuthStore';
import styles from './styles';

// ─── Utilidad: distancia Haversine en km ─────────────────────────────────────
const haversineKm = (lat1, lng1, lat2, lng2) => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const SearchResults = ({ origin, destination, onBack }) => {
  const bottomSheetRef = useRef(null);
  const mapRecenterRef = useRef(null);
  const mapFocusOriginRef = useRef(null);
  const animatedIndex = useSharedValue(1);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const snapPoints = useMemo(() => ['15%', '50%', '78%'], []);
  const [isConfirming, setIsConfirming] = useState(false);
  const [selectedTypeId, setSelectedTypeId] = useState('0'); // UberX por defecto

  const user = useAuthStore((s) => s.user);

  // Cuando presiona atrás, re-centra la ruta en el mapa
  const handleBackWithRecenter = useCallback(() => {
    if (mapRecenterRef.current) {
      mapRecenterRef.current();
    }
    onBack();
  }, [onBack]);

  // Calcular distancia y duración dinámicamente cuando cambian origin/destination
  const { distanceKm, durationMin } = useMemo(() => {
    if (!origin || !destination) return { distanceKm: 0, durationMin: 0 };
    const km = haversineKm(origin.latitude, origin.longitude, destination.latitude, destination.longitude);
    const min = Math.round((km / 30) * 60); // 30 km/h promedio ciudad
    return { distanceKm: parseFloat(km.toFixed(1)), durationMin: min };
  }, [origin, destination]);

  // Padding inferior del mapa = 40% de pantalla (el sheet al 50% ocupa ~50%, así que 40% es seguro)
  const routeBottomPadding = height * 0.40;

  // Determinar si mostrar la ruta basándose en si hay origen y destino válidos
  const showRoute = origin?.latitude && origin?.longitude && destination?.latitude && destination?.longitude;

  const handleConfirmRide = useCallback(async () => {
    if (!origin || !destination) return;
    setIsConfirming(true);
    try {
      await createOrder({
        passengerUsername: user?.username ?? user?.userId ?? 'unknown',
        originLat: origin.latitude,
        originLng: origin.longitude,
        destLat: destination.latitude,
        destLng: destination.longitude,
        status: 'PENDING',
      });
      // Viaje activo → centrar en origen antes de salir
      if (mapFocusOriginRef.current) {
        mapFocusOriginRef.current();
      }
      Alert.alert('¡Viaje solicitado!', 'Tu conductor está en camino.');
      onBack();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo crear el viaje';
      Alert.alert('Error', msg);
    } finally {
      setIsConfirming(false);
    }
  }, [origin, destination, user, onBack]);

  const animatedMapStyle = useAnimatedStyle(() => {
    const mapHeightPercentage = interpolate(
      animatedIndex.value,
      [0, 1, 2],
      [0.85, 0.50, 0.22],
      Extrapolate.CLAMP
    );
    return { height: height * mapHeightPercentage };
  });

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <Header onBack={handleBackWithRecenter} />
      <Animated.View style={[styles.mapContainer, animatedMapStyle]}>
        <HomeMap
          showRoute={showRoute}
          origin={origin}
          destination={destination}
          routeStrokeWidth={5}
          routeStrokeColor="#3b82f6"
          routeBottomPadding={routeBottomPadding}
          onRecenterReady={(fn) => { mapRecenterRef.current = fn; }}
          onFocusOriginReady={(fn) => { mapFocusOriginRef.current = fn; }}
        />
      </Animated.View>
      <BottomSheet
        ref={bottomSheetRef}
        snapPoints={snapPoints}
        index={1}
        enablePanDownToClose={false}
        handleIndicatorStyle={styles.indicator}
        backgroundStyle={styles.bottomSheetBackground}
        animatedIndex={animatedIndex}
      >
        <UberTypes
          onConfirm={handleConfirmRide}
          isConfirming={isConfirming}
          distanceKm={distanceKm}
          durationMin={durationMin}
          selectedTypeId={selectedTypeId}
          onSelectType={setSelectedTypeId}
        />
      </BottomSheet>
    </View>
  );
};

export default SearchResults;