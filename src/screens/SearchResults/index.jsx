import React, { useRef, useMemo, useState, useCallback, useEffect } from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import BottomSheet from '@gorhom/bottom-sheet';
import UberTypes from '../../components/UberTypes';
import HomeMap from '../../components/HomeMap';
import Header from '../../components/Header';
import typesData from '../../assets/data/types';
import { estimateTrip } from '../../services/tripEstimateService';
import { useCars } from '../../hooks/useCars';
import styles from './styles';

const TYPE_MULTIPLIER = {
  'Go Taxi': 1.0,
  'Go Select': 1.15,
  'Go Deluxe': 1.35,
  'Go Crew': 1.25,
  'Go Moto': 0.85,
  'Go Green': 1.1,
};

const ADDITIONAL_OPTIONS = [
  { id: 'music', label: 'Seleccionar música', iconName: 'musical-notes-outline', preferenceCode: 'music_request' },
  { id: 'ac', label: 'Aire acondicionado', iconName: 'snow-outline', preferenceCode: 'cold_ac' },
  { id: 'luggage', label: 'Espacio para equipaje', iconName: 'cube-outline', preferenceCode: 'luggage_space' },
];

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const buildLocalFareByType = (distanceValueKm) => {
  const safeDistance = Number.isFinite(distanceValueKm) && distanceValueKm > 0 ? distanceValueKm : 1;
  const baseFare = Math.round(18 + safeDistance * 12.5);

  return typesData.reduce((acc, type) => {
    const multiplier = TYPE_MULTIPLIER[type.type] ?? 1;
    acc[type.type] = Math.max(1, Math.round(baseFare * multiplier));
    return acc;
  }, {});
};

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

const SearchResults = ({ origin, destination, onBack, onConfirmRide, tripPlan = null, userRegion = null }) => {
  const bottomSheetRef = useRef(null);
  const mapRecenterRef = useRef(null);
  const mapFocusOriginRef = useRef(null);
  // Conductores reales a <= 5 km de la ubicación del usuario (sin mock)
  const { cars } = useCars(userRegion);
  const { height } = useWindowDimensions();
  const snapPoints = useMemo(() => ['15%', '50%', '78%'], []);
  const [selectedTypeId, setSelectedTypeId] = useState('0'); // Go Taxi por defecto
  const [isConfirming, setIsConfirming] = useState(false);
  const [fareByType, setFareByType] = useState({});
  const [estimatedDistanceKm, setEstimatedDistanceKm] = useState(null);
  const [quoteAdjustmentPercent, setQuoteAdjustmentPercent] = useState(0);
  const [selectedAdditionalOptionIds, setSelectedAdditionalOptionIds] = useState([]);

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
  const routeBottomPadding = height * 0.50;

  useEffect(() => {
    let cancelled = false;

    const hydrateBackendEstimate = async () => {
      if (!origin || !destination) {
        if (!cancelled) {
          setFareByType({});
          setEstimatedDistanceKm(null);
        }
        return;
      }

      const pointOrigin = { lat: origin.latitude, lng: origin.longitude };
      const pointDestination = { lat: destination.latitude, lng: destination.longitude };

      try {
        const estimates = await Promise.allSettled(
          typesData.map(async (type) => {
            const result = await estimateTrip({
              origin: pointOrigin,
              destination: pointDestination,
              rideType: type.type,
            });

            return {
              type: type.type,
              amount: Math.round(result.amount),
              distanceKm: result.distanceKm,
            };
          }),
        );

        if (cancelled) return;

        const successfulEstimates = estimates
          .filter((item) => item.status === 'fulfilled')
          .map((item) => item.value);

        if (successfulEstimates.length === 0) {
          const fallbackDistanceKm = haversineKm(
            origin.latitude,
            origin.longitude,
            destination.latitude,
            destination.longitude,
          );
          setFareByType(buildLocalFareByType(fallbackDistanceKm));
          setEstimatedDistanceKm(Number(fallbackDistanceKm.toFixed(2)));
          return;
        }

        const nextFareByType = successfulEstimates.reduce((acc, item) => {
          acc[item.type] = item.amount;
          return acc;
        }, {});

        const estimateValues = Object.values(nextFareByType).filter(
          (value) => typeof value === 'number' && Number.isFinite(value),
        );

        if (estimateValues.length > 1) {
          const minEstimate = Math.min(...estimateValues);
          const maxEstimate = Math.max(...estimateValues);
          const areAllSameFare = Math.abs(maxEstimate - minEstimate) <= 1;

          if (areAllSameFare) {
            const anchorFare = estimateValues[0];
            Object.keys(nextFareByType).forEach((typeName) => {
              const multiplier = TYPE_MULTIPLIER[typeName] ?? 1;
              nextFareByType[typeName] = Math.max(1, Math.round(anchorFare * multiplier));
            });
          }
        }

        setFareByType(nextFareByType);
        setEstimatedDistanceKm(successfulEstimates[0]?.distanceKm ?? null);
      } catch {
        if (cancelled) return;
        const fallbackDistanceKm = haversineKm(
          origin.latitude,
          origin.longitude,
          destination.latitude,
          destination.longitude,
        );
        setFareByType(buildLocalFareByType(fallbackDistanceKm));
        setEstimatedDistanceKm(Number(fallbackDistanceKm.toFixed(2)));
      }
    };

    void hydrateBackendEstimate();

    return () => {
      cancelled = true;
    };
  }, [destination, origin]);

  // Determinar si mostrar la ruta basándose en si hay origen y destino válidos
  const showRoute = origin?.latitude && origin?.longitude && destination?.latitude && destination?.longitude;

  const selectedType = useMemo(
    () => typesData.find((type) => type.id === selectedTypeId) ?? typesData[0],
    [selectedTypeId],
  );

  const effectiveDistanceKm = estimatedDistanceKm ?? distanceKm;

  const selectedBackendFare = useMemo(() => {
    const selectedTypeName = selectedType?.type ?? 'Go Taxi';
    const fare = fareByType[selectedTypeName];
    return typeof fare === 'number' && Number.isFinite(fare) ? fare : null;
  }, [fareByType, selectedType]);

  const selectedServiceMultiplier = useMemo(() => {
    const selectedTypeName = selectedType?.type ?? 'Go Taxi';
    return TYPE_MULTIPLIER[selectedTypeName] ?? 1;
  }, [selectedType]);

  const isFallbackFare = selectedBackendFare == null && selectedType?.price != null;

  const selectedPrice = useMemo(() => {
    const baseFare = selectedBackendFare ?? selectedType?.price ?? null;
    if (baseFare == null) return null;

    return Math.max(
      1,
      Math.round(baseFare * (1 + quoteAdjustmentPercent / 100)),
    );
  }, [quoteAdjustmentPercent, selectedBackendFare, selectedType]);

  const selectedMultiplierApplied = useMemo(() => {
    const adjustmentMultiplier = 1 + quoteAdjustmentPercent / 100;
    return Number(clamp(selectedServiceMultiplier * adjustmentMultiplier, 1.0, 1.8).toFixed(2));
  }, [quoteAdjustmentPercent, selectedServiceMultiplier]);

  const selectedBaseFare = useMemo(() => {
    if (selectedPrice == null) return null;
    if (!Number.isFinite(selectedMultiplierApplied) || selectedMultiplierApplied <= 0) {
      return Number(selectedPrice.toFixed(2));
    }
    return Number((selectedPrice / selectedMultiplierApplied).toFixed(2));
  }, [selectedMultiplierApplied, selectedPrice]);

  const selectedAdditionalPreferences = useMemo(() => {
    if (!selectedAdditionalOptionIds.length) return [];

    return ADDITIONAL_OPTIONS
      .filter((option) => selectedAdditionalOptionIds.includes(option.id))
      .map((option) => option.preferenceCode);
  }, [selectedAdditionalOptionIds]);

  const handleChangeQuoteAdjustment = useCallback((nextPercent) => {
    const normalized = Math.max(-10, Math.min(20, nextPercent));
    setQuoteAdjustmentPercent(normalized);
  }, []);

  const handleToggleAdditionalOption = useCallback((optionId) => {
    setSelectedAdditionalOptionIds((current) => {
      if (current.includes(optionId)) {
        return current.filter((id) => id !== optionId);
      }

      return [...current, optionId];
    });
  }, []);

  const handleConfirmRide = useCallback(() => {
    if (!origin || !destination || isConfirming || selectedPrice == null) {
      return;
    }

    const serviceType = selectedType?.type ?? 'Go Taxi';

    setIsConfirming(true);

    setTimeout(() => {
        onConfirmRide?.({  
        serviceType,
        price: selectedPrice,
        distanceKm: effectiveDistanceKm,
        baseFare: selectedBaseFare,
        multiplierApplied: selectedMultiplierApplied,
        preferences: selectedAdditionalPreferences,
        tripPlan,
      });
      setIsConfirming(false);
    }, 100);
  }, [
    origin,
    destination,
    isConfirming,
    selectedPrice,
    selectedType,
    onConfirmRide,
    effectiveDistanceKm,
    selectedBaseFare,
    selectedMultiplierApplied,
    selectedAdditionalPreferences,
    tripPlan,
  ]);

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <Header onBack={handleBackWithRecenter} />
      <View style={[styles.mapContainer, StyleSheet.absoluteFillObject]}>
        <HomeMap
          showRoute={showRoute}
          origin={origin}
          destination={destination}
          cars={cars}
          routeStrokeWidth={5}
          routeStrokeColor="#3b82f6"
          routeBottomPadding={routeBottomPadding}
          onRecenterReady={(fn) => { mapRecenterRef.current = fn; }}
          onFocusOriginReady={(fn) => { mapFocusOriginRef.current = fn; }}
          showBrandUserMarker={!!userRegion}
          userRegion={userRegion}
        />
      </View>
      <BottomSheet
        ref={bottomSheetRef}
        snapPoints={snapPoints}
        index={1}
        enablePanDownToClose={false}
        handleIndicatorStyle={styles.indicator}
        backgroundStyle={styles.bottomSheetBackground}
      >
        <UberTypes
          onConfirm={handleConfirmRide}
          isConfirming={isConfirming}
          distanceKm={effectiveDistanceKm}
          durationMin={durationMin}
          selectedTypeId={selectedTypeId}
          onSelectType={setSelectedTypeId}
          fareByType={fareByType}
          quoteAdjustmentPercent={quoteAdjustmentPercent}
          onChangeQuoteAdjustment={handleChangeQuoteAdjustment}
          quotedPrice={selectedPrice}
          hasBackendFare={selectedBackendFare != null}
          isFallbackFare={isFallbackFare}
          additionalOptions={ADDITIONAL_OPTIONS}
          selectedAdditionalOptionIds={selectedAdditionalOptionIds}
          onToggleAdditionalOption={handleToggleAdditionalOption}
        />
      </BottomSheet>
    </View>
  );
};

export default SearchResults;