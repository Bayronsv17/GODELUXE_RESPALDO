import React, { useCallback, useEffect, useMemo, useRef, useState, memo } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { GOOGLE_MAPS_API_KEY } from '../../config/env';
import { useRecentTrips } from '../../hooks/useRecentTrips';
import {
  anchorCellKey,
  buildAutocompleteBody,
  rankRecentsByProximity,
  resolveSearchAnchor,
} from '../../utils/placeProximity';
import { createSavedPlace } from '../../services/amplifyDataService';
import { invalidateSavedPlacesCache } from '../../hooks/useSavedPlaces';
import styles from './styles';
import Header from '../../components/Header';
import SavedPlacesSheet from '../../components/SavedPlacesSheet';
import SavePlaceModal from '../../components/SavePlaceModal';

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------
const PLACES_AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const PLACES_DETAILS_URL      = 'https://places.googleapis.com/v1/places/';
const CACHE_DURATION          = 5 * 60 * 1000; // 5 min
const DEBOUNCE_MS             = 250;
const RECENT_TRIPS_LIMIT      = 4;

/** RECENT_SEARCHES eliminado: reemplazado por useRecentTrips (DynamoDB) */

const QUICK_ACTIONS = [
  { id: 'city',  icon: 'language',   label: 'Buscar en otra ciudad' },
  { id: 'map',   icon: 'pin-drop',   label: 'Marcar en el mapa'    },
  { id: 'saved', icon: 'star-border', label: 'Lugares guardados'   },
];

const buildScheduleOptions = () => {
  const now = new Date();
  const in15Minutes = new Date(now.getTime() + 15 * 60 * 1000);
  const in30Minutes = new Date(now.getTime() + 30 * 60 * 1000);
  const in60Minutes = new Date(now.getTime() + 60 * 60 * 1000);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);

  const formatLabel = (date) => {
    return date.toLocaleString('es-MX', {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  return [
    { id: 'now', label: 'Ahora', mode: 'now', scheduledFor: null },
    { id: '15m', label: `En 15 min · ${formatLabel(in15Minutes)}`, mode: 'scheduled', scheduledFor: in15Minutes.toISOString() },
    { id: '30m', label: `En 30 min · ${formatLabel(in30Minutes)}`, mode: 'scheduled', scheduledFor: in30Minutes.toISOString() },
    { id: '60m', label: `En 1 hora · ${formatLabel(in60Minutes)}`, mode: 'scheduled', scheduledFor: in60Minutes.toISOString() },
    { id: 'tomorrow-8', label: `Mañana · ${formatLabel(tomorrow)}`, mode: 'scheduled', scheduledFor: tomorrow.toISOString() },
  ];
};

// ---------------------------------------------------------------------------
// Capa de servicio — sin lógica UI
// ---------------------------------------------------------------------------
const autocompleteCache = new Map();

const generateSessionToken = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    // eslint-disable-next-line no-bitwise
    const r = Math.random() * 16 | 0;
    // eslint-disable-next-line no-bitwise
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });

const parseSuggestions = (json) =>
  (Array.isArray(json?.suggestions) ? json.suggestions : [])
    .map((item) => item?.placePrediction)
    .filter(Boolean)
    .map((p) => ({
      place_id:    p.placeId,
      description: p.text?.text || p.structuredFormat?.mainText?.text || '',
      secondary:   p.structuredFormat?.secondaryText?.text || '',
    }))
    .filter((item) => item.place_id && item.description);

const fetchAutocomplete = async (input, sessionToken, anchor = null) => {
  // La caché se particiona por celda del ancla: el mismo texto en otra
  // ciudad no debe reutilizar sugerencias (antes la clave incluía el
  // sessionToken, que rota por selección y anulaba la caché).
  const cacheKey = `${input.toLowerCase()}|${anchorCellKey(anchor)}`;
  const cached   = autocompleteCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_DURATION) return cached.data;

  const response = await fetch(PLACES_AUTOCOMPLETE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY },
    body: JSON.stringify(buildAutocompleteBody(input, { sessionToken, anchor })),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json?.error?.message || 'Places autocomplete failed');

  const results = parseSuggestions(json);
  autocompleteCache.set(cacheKey, { data: results, timestamp: Date.now() });
  if (autocompleteCache.size > 20) autocompleteCache.delete(autocompleteCache.keys().next().value);
  return results;
};

const fetchPlaceDetails = async (placeId, sessionToken) => {
  const response = await fetch(`${PLACES_DETAILS_URL}${placeId}`, {
    method: 'GET',
    headers: {
      'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
      'X-Goog-FieldMask': 'location,displayName,formattedAddress',
    },
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json?.error?.message || 'Places details failed');
  const location = json?.location;
  if (!location?.latitude || !location?.longitude) throw new Error('No location data');
  return {
    location,
    displayName:      json?.displayName?.text || json?.displayName,
    formattedAddress: json?.formattedAddress,
  };
};

// ---------------------------------------------------------------------------
// Sub-componentes memoizados (performance.md: memoizar componentes)
// ---------------------------------------------------------------------------

/** Fila de sugerencia de autocompletado */
const SuggestionRow = memo(({ item, onPress }) => (
  <TouchableOpacity style={styles.listRow} onPress={() => onPress(item)} activeOpacity={0.6}>
    <View style={styles.listIconWrap}>
      <MaterialIcons name="location-on" size={20} color="#555" />
    </View>
    <View style={styles.listTextWrap}>
      <Text style={styles.listTitle} numberOfLines={1}>{item.description}</Text>
      {!!item.secondary && (
        <Text style={styles.listSubtitle} numberOfLines={1}>{item.secondary}</Text>
      )}
    </View>
  </TouchableOpacity>
));

/** Fila de búsqueda reciente con distancia */
const RecentRow = memo(({ item, onPress, onSavePress }) => (
  <View style={styles.listRow}>
    <TouchableOpacity style={styles.recentRowMain} onPress={() => onPress(item)} activeOpacity={0.6}>
      <View style={styles.listIconWrap}>
        <MaterialIcons name="access-time" size={20} color="#555" />
      </View>
      <View style={styles.listTextWrap}>
        <Text style={styles.listTitle} numberOfLines={1}>{item.title}</Text>
        <Text style={styles.listSubtitle} numberOfLines={1}>{item.subtitle}</Text>
      </View>
      <Text style={styles.distanceText}>{item.distance}</Text>
    </TouchableOpacity>
    <TouchableOpacity style={styles.starBtn} onPress={() => onSavePress(item)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
      <MaterialIcons name="star-border" size={22} color="#777" />
    </TouchableOpacity>
  </View>
));

/** Fila de acción rápida */
const ActionRow = memo(({ item, onPress }) => (
  <TouchableOpacity style={styles.listRow} activeOpacity={0.6} onPress={() => onPress && onPress(item)}>
    <View style={[styles.listIconWrap, styles.listIconCircle]}>
      <MaterialIcons name={item.icon} size={18} color="#333" />
    </View>
    <Text style={styles.listTitle}>{item.label}</Text>
  </TouchableOpacity>
));

// ─── Chip "Para mí" con glassmorphism + ripple ──────────────────────────

const ParaMiChip = memo(() => {
  const rippleAnim = useRef(new Animated.Value(0)).current;
  const iconScale = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    rippleAnim.setValue(0);
    Animated.parallel([
      Animated.timing(rippleAnim, {
        toValue: 1,
        duration: 500,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.timing(iconScale, {
          toValue: 0.8,
          duration: 80,
          useNativeDriver: true,
        }),
        Animated.timing(iconScale, {
          toValue: 1,
          duration: 150,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  };

  const handlePressOut = () => {
    rippleAnim.setValue(0);
  };

  return (
    <TouchableOpacity
      style={styles.chipGlass}
      activeOpacity={0.85}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: 100,
            backgroundColor: 'rgba(28,28,28,0.07)',
            transform: [{ scale: rippleAnim }],
            opacity: rippleAnim.interpolate({
              inputRange: [0, 0.4, 1],
              outputRange: [0, 0.7, 0],
            }),
          },
        ]}
      />
      <Animated.View style={{ transform: [{ scale: iconScale }] }}>
        <MaterialIcons name="person-outline" size={15} color="#1c1c1c" />
      </Animated.View>
      <Text style={styles.chipGlassText}>Para mí</Text>
      <MaterialIcons name="keyboard-arrow-down" size={16} color="#1c1c1c" />
    </TouchableOpacity>
  );
});

// ---------------------------------------------------------------------------
// Pantalla principal
// ---------------------------------------------------------------------------

/**
 * DestinationSearch — rediseño estilo Uber (modo claro).
 * Estado unificado: un solo `activeField` determina cuál input
 * está siendo buscado y qué lista se muestra debajo.
 *
 * @param {{
 *   onSearchComplete: (origin: object, destination: object) => void,
 *   onBack?: () => void
 * }} props
 */
const ListSeparator = () => <View style={styles.separator} />;

const DestinationSearch = ({
  onSearchComplete,
  onBack,
  onQuickAction,
  mapMark = null,
  prefillOrigin = null,
  prefillDestination = null,
  initialTripPlan = null,
  onCancelMark = null,
  // GPS actual (userLocation de RideBookingFlow). Se usa como ancla de
  // cercanía cuando el usuario aún no eligió origen.
  searchAnchor = null,
}) => {
  const [activeField,       setActiveField]       = useState('destination');
  const [fromText,          setFromText]          = useState('');
  const [destinationText,   setDestinationText]   = useState('');
  const [originDetails,     setOriginDetails]     = useState(null);
  const [destinationDetails,setDestinationDetails]= useState(null);
  const [suggestions,       setSuggestions]       = useState([]);
  const [isLoading,         setIsLoading]         = useState(false);
  const [isScheduleModalVisible, setIsScheduleModalVisible] = useState(false);
  const [isSavedPlacesSheetVisible, setIsSavedPlacesSheetVisible] = useState(false);
  const [saveModalVisible, setSaveModalVisible] = useState(false);
  const [pendingSavePlace, setPendingSavePlace] = useState(null);
  const [isSavingPlace, setIsSavingPlace] = useState(false);
  const [savePlaceError, setSavePlaceError] = useState(null);
  const [tripPlan, setTripPlan] = useState(initialTripPlan ?? { mode: 'now', scheduledFor: null, label: 'Ahora' });
  const [customScheduleDate, setCustomScheduleDate] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() + 30);
    return d;
  });
  const [isCustomSchedule, setIsCustomSchedule] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);

  const scheduleOptions = useMemo(() => buildScheduleOptions(), []);

  // Recientes reales desde DynamoDB via owner-auth
  const { recentItems, isLoading: isLoadingRecents } = useRecentTrips({ mode: 'compact', limit: RECENT_TRIPS_LIMIT, skipTripLookup: true });

  // When RideBookingFlow informs us of a map tap, fill the correct field then clear it
  useEffect(() => {
    if (!mapMark) return;
    const label = mapMark.displayName || `${mapMark.coord.latitude.toFixed(5)}, ${mapMark.coord.longitude.toFixed(5)}`;
    const details = {
      location: { latitude: mapMark.coord.latitude, longitude: mapMark.coord.longitude },
      displayName: label,
      formattedAddress: label,
    };
    if (mapMark.field === 'origin') {
      setFromText(label);
      setOriginDetails(details);
    } else {
      setDestinationText(label);
      setDestinationDetails(details);
    }
    // Let parent know the mark has been consumed so it can reset pendingMapMark
    onCancelMark?.();
  }, [mapMark, onCancelMark]);

  // Sync incoming prefill values from RideBookingFlow so both fields can be hydrated.
  useEffect(() => {
    if (!prefillOrigin?.latitude || !prefillOrigin?.longitude) return;

    const label =
      prefillOrigin.displayName ||
      prefillOrigin.formattedAddress ||
      `${prefillOrigin.latitude.toFixed(5)}, ${prefillOrigin.longitude.toFixed(5)}`;

    setFromText(label);
    setOriginDetails({
      location: { latitude: prefillOrigin.latitude, longitude: prefillOrigin.longitude },
      displayName: prefillOrigin.displayName || label,
      formattedAddress: prefillOrigin.formattedAddress || label,
    });
  }, [prefillOrigin]);

  useEffect(() => {
    if (!prefillDestination?.latitude || !prefillDestination?.longitude) return;

    const label =
      prefillDestination.displayName ||
      prefillDestination.formattedAddress ||
      `${prefillDestination.latitude.toFixed(5)}, ${prefillDestination.longitude.toFixed(5)}`;

    setDestinationText(label);
    setDestinationDetails({
      location: {
        latitude: prefillDestination.latitude,
        longitude: prefillDestination.longitude,
      },
      displayName: prefillDestination.displayName || label,
      formattedAddress: prefillDestination.formattedAddress || label,
    });
  }, [prefillDestination]);

  useEffect(() => {
    if (!initialTripPlan) return;
    setTripPlan(initialTripPlan);
  }, [initialTripPlan]);

  const originRef      = useRef(null);
  const destinationRef = useRef(null);
  const sessionToken   = useRef(generateSessionToken());
  const suppressRef    = useRef(false);
  const debounceRef    = useRef(null);

  // Ancla de cercanía: origen ya elegido (su ciudad) → GPS actual →
  // origen prellenado. Sin ancla, la búsqueda es global (fallback anterior).
  const searchAnchorPoint = useMemo(
    () => resolveSearchAnchor(originDetails?.location, searchAnchor, prefillOrigin),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      originDetails?.location?.latitude,
      originDetails?.location?.longitude,
      searchAnchor?.latitude,
      searchAnchor?.longitude,
      prefillOrigin?.latitude,
      prefillOrigin?.longitude,
    ],
  );
  const anchorKey = anchorCellKey(searchAnchorPoint);

  // Texto activo según el campo enfocado
  const activeText = activeField === 'origin' ? fromText : destinationText;

  // Autocomplete con debounce cada vez que cambia el texto activo.
  // Se re-ejecuta si cambia de ciudad (anchorKey) para re-rankear.
  useEffect(() => {
    if (suppressRef.current) {
      suppressRef.current = false;
      setSuggestions([]);
      return;
    }
    clearTimeout(debounceRef.current);
    if (!activeText || activeText.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      try {
        setIsLoading(true);
        const results = await fetchAutocomplete(activeText.trim(), sessionToken.current, searchAnchorPoint);
        setSuggestions(results);
      } catch {
        setSuggestions([]);
      } finally {
        setIsLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(debounceRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeText, anchorKey]);

  const handleSelectSuggestion = useCallback(async (item) => {
    suppressRef.current = true;
    const text = item.description;

    if (activeField === 'origin') {
      setFromText(text);
    } else {
      setDestinationText(text);
    }
    setSuggestions([]);

    try {
      let details = null;
      let retries = 3;
      while (retries > 0 && !details) {
        try {
          details = await fetchPlaceDetails(item.place_id, sessionToken.current);
        } catch {
          retries--;
          if (retries > 0) await new Promise((r) => setTimeout(r, 500));
        }
      }
      if (!details) details = { location: { latitude: 21.5, longitude: -104.9 } };

      if (activeField === 'origin') {
        setOriginDetails(details);
        // Auto-avanzar al campo destino
        setTimeout(() => destinationRef.current?.focus(), 100);
      } else {
        setDestinationDetails(details);
        destinationRef.current?.blur();
      }

      sessionToken.current = generateSessionToken();
    } catch {
      // silently fail — UI ya actualizó el texto
    }
  }, [activeField]);

  const handleSelectSavedPlace = useCallback((place) => {
    const label = place.label;
    const details = {
      location: { latitude: place.latitude, longitude: place.longitude },
      displayName: place.displayName ?? place.label,
      formattedAddress: place.address,
    };
    if (activeField === 'origin') {
      setFromText(label);
      setOriginDetails(details);
      setTimeout(() => destinationRef.current?.focus(), 100);
    } else {
      setDestinationText(label);
      setDestinationDetails(details);
      destinationRef.current?.blur();
    }
    setSuggestions([]);
    setIsSavedPlacesSheetVisible(false);
  }, [activeField]);

  const handleSelectRecent = useCallback((item) => {
    // FIX: setear también los detalles con coords para que canSearch=true y el botón (+) funcione
    if (activeField === 'origin') {
      setFromText(item.title);
      setOriginDetails({
        location: { latitude: item.originCoords.latitude, longitude: item.originCoords.longitude },
        displayName: item.originCoords.displayName,
        formattedAddress: item.originCoords.formattedAddress,
      });
    } else {
      setDestinationText(item.title);
      setDestinationDetails({
        location: { latitude: item.destCoords.latitude, longitude: item.destCoords.longitude },
        displayName: item.destCoords.displayName,
        formattedAddress: item.destCoords.formattedAddress,
      });
    }
    setSuggestions([]);
  }, [activeField]);

  const handleSavePlace = useCallback((item) => {
    const dest = item.destCoords || item.originCoords;
    if (!dest) return;
    setPendingSavePlace({
      defaultLabel: item.title,
      address: dest.formattedAddress ?? dest.displayName ?? item.title,
      displayName: dest.displayName ?? item.title,
      latitude: dest.latitude,
      longitude: dest.longitude,
    });
    setSavePlaceError(null);
    setSaveModalVisible(true);
  }, []);

  const handleConfirmSave = useCallback(async (label) => {
    if (!pendingSavePlace) return;
    setIsSavingPlace(true);
    setSavePlaceError(null);
    try {
      await createSavedPlace({
        label: label.trim(),
        address: pendingSavePlace.address,
        displayName: pendingSavePlace.displayName,
        latitude: pendingSavePlace.latitude,
        longitude: pendingSavePlace.longitude,
      });
      invalidateSavedPlacesCache();
      setSaveModalVisible(false);
      setPendingSavePlace(null);
    } catch {
      setSavePlaceError('No se pudo guardar el lugar. Intenta de nuevo.');
    } finally {
      setIsSavingPlace(false);
    }
  }, [pendingSavePlace]);

  const handleSearch = useCallback(() => {
    if (!originDetails || !destinationDetails) return;
    onSearchComplete?.(
      {
        latitude: originDetails.location.latitude,
        longitude: originDetails.location.longitude,
        displayName: originDetails.displayName,
        formattedAddress: originDetails.formattedAddress,
      },
      {
        latitude: destinationDetails.location.latitude,
        longitude: destinationDetails.location.longitude,
        displayName: destinationDetails.displayName,
        formattedAddress: destinationDetails.formattedAddress,
      },
      tripPlan,
    );
  }, [originDetails, destinationDetails, onSearchComplete, tripPlan]);

  const canSearch = originDetails && destinationDetails;

  const recentQueue = useMemo(() => {
    // Predictivo local: cercanos al ancla primero, el resto por recencia.
    const ranked = rankRecentsByProximity(
      recentItems,
      searchAnchorPoint,
      (item) => item.destCoords ?? item.originCoords,
    );
    return ranked.slice(0, RECENT_TRIPS_LIMIT);
  }, [recentItems, searchAnchorPoint]);

  // Lista dinámica: sugerencias || recientes (últimos 5) + acciones
  const listData = useMemo(() => {
    if (suggestions.length > 0)
      return suggestions.map((s) => ({ ...s, _type: 'suggestion' }));
    return [
      ...recentQueue.map((r) => ({ ...r, _type: 'recent' })),
      ...QUICK_ACTIONS.map((a)  => ({ ...a, _type: 'action'  })),
    ];
  }, [suggestions, recentQueue]);

  const handleQuickAction = useCallback((item) => {
    if (item.id === 'saved') {
      setIsSavedPlacesSheetVisible(true);
      return;
    }
    onQuickAction?.(item.id, activeField);
  }, [onQuickAction, activeField]);

  const renderItem = useCallback(({ item }) => {
    if (item._type === 'suggestion') return <SuggestionRow item={item} onPress={handleSelectSuggestion} />;
    if (item._type === 'recent')     return <RecentRow     item={item} onPress={handleSelectRecent} onSavePress={handleSavePlace} />;
    return <ActionRow item={item} onPress={handleQuickAction} />;
  }, [handleSelectSuggestion, handleSelectRecent, handleQuickAction, handleSavePlace]);

  const handleSelectScheduleOption = useCallback((option) => {
    setTripPlan({
      mode: option.mode,
      scheduledFor: option.scheduledFor,
      label: option.label,
    });
    setIsCustomSchedule(false);
    setIsScheduleModalVisible(false);
  }, []);

  const handleCustomDateChange = useCallback((_event, selectedDate) => {
    if (Platform.OS === 'android') setShowDatePicker(false);
    if (selectedDate) {
      setCustomScheduleDate((prev) => {
        const next = new Date(prev);
        next.setFullYear(selectedDate.getFullYear());
        next.setMonth(selectedDate.getMonth());
        next.setDate(selectedDate.getDate());
        return next;
      });
      if (Platform.OS === 'android') {
        setTimeout(() => setShowTimePicker(true), 300);
      }
    }
  }, []);

  const handleCustomTimeChange = useCallback((_event, selectedTime) => {
    if (Platform.OS === 'android') setShowTimePicker(false);
    if (selectedTime) {
      setCustomScheduleDate((prev) => {
        const next = new Date(prev);
        next.setHours(selectedTime.getHours());
        next.setMinutes(selectedTime.getMinutes());
        return next;
      });
    }
  }, []);

  const handleConfirmCustomSchedule = useCallback(() => {
    const label = customScheduleDate.toLocaleString('es-MX', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
    setTripPlan({
      mode: 'scheduled',
      scheduledFor: customScheduleDate.toISOString(),
      label: `Personalizado · ${label}`,
    });
    setIsCustomSchedule(false);
    setIsScheduleModalVisible(false);
  }, [customScheduleDate]);

  const formatCustomDateLabel = useCallback((date) => {
    return date.toLocaleDateString('es-MX', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, []);

  const formatCustomTimeLabel = useCallback((date) => {
    return date.toLocaleTimeString('es-MX', {
      hour: 'numeric',
      minute: '2-digit',
    });
  }, []);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>

      <Header title="Planea tu viaje" onBack={onBack} />
      {/* ── Chips ── */}
      <View style={styles.chipsRow}>
        <TouchableOpacity style={styles.chip} activeOpacity={0.7} onPress={() => {
          setIsScheduleModalVisible(true);
          setIsCustomSchedule(false);
          const d = new Date();
          d.setMinutes(d.getMinutes() + 30);
          setCustomScheduleDate(d);
        }}>
          <MaterialIcons name="access-time" size={15} color="#1c1c1c" />
          <Text style={styles.chipText}>{tripPlan.label}</Text>
          <MaterialIcons name="keyboard-arrow-down" size={16} color="#1c1c1c" />
        </TouchableOpacity>
        <ParaMiChip />
      </View>

      {/* ── Input card con conector ── */}
      <View style={styles.inputCard}>
        {/* Conector visual izquierdo */}
        <View style={styles.connector}>
          <View style={styles.connectorDotOrigin} />
          <View style={styles.connectorLine} />
          <View style={styles.connectorDotDestination} />
        </View>

        {/* Campos de texto */}
        <View style={styles.inputsCol}>
          <TextInput
            ref={originRef}
            style={[
              styles.inputField,
              styles.inputFieldDivider,
              activeField === 'origin' && styles.inputFieldActive,
            ]}
            placeholder="Desde"
            placeholderTextColor="#aaa"
            value={fromText}
            onChangeText={setFromText}
            onFocus={() => setActiveField('origin')}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="next"
            onSubmitEditing={() => destinationRef.current?.focus()}
          />
          <TextInput
            ref={destinationRef}
            style={[
              styles.inputField,
              activeField === 'destination' && styles.inputFieldActive,
            ]}
            placeholder="¿A dónde voy?"
            placeholderTextColor="#aaa"
            value={destinationText}
            onChangeText={setDestinationText}
            onFocus={() => setActiveField('destination')}
            autoCorrect={false}
            autoCapitalize="none"
            autoFocus
            returnKeyType="search"
          />
        </View>

        {/* Botón buscar — activo cuando ambas direcciones están listas */}
        <TouchableOpacity
          style={[styles.addStopBtn, canSearch && styles.addStopBtnActive]}
          onPress={handleSearch}
          disabled={!canSearch}
          activeOpacity={0.7}
        >
          <MaterialIcons name="add" size={22} color={canSearch ? '#fff' : '#ccc'} />
        </TouchableOpacity>
      </View>

      {/* ── Lista unificada: sugerencias | recientes + acciones ── */}
      {(() => {
        // Spinner solo cuando NO hay nada que mostrar (ni sugerencias, ni recientes)
        const showListSpinner = isLoadingRecents && recentItems.length === 0 && suggestions.length === 0;
        if (isLoading || showListSpinner) {
          return <ActivityIndicator style={styles.loader} color="#1c1c1c" />;
        }
        return (
          <FlatList
            data={listData}
            keyExtractor={(item) => item.id ?? item.place_id}
            renderItem={renderItem}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.listContent}
            ItemSeparatorComponent={ListSeparator}
          />
        );
      })()}

      <Modal
        visible={isScheduleModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsScheduleModalVisible(false)}
      >
        <View style={styles.scheduleModalBackdrop}>
          <View style={styles.scheduleModalCard}>
            <Text style={styles.scheduleModalTitle}>Programa tu viaje</Text>
            <Text style={styles.scheduleModalSubtitle}>Elige cuándo quieres salir.</Text>

            {scheduleOptions.map((option) => {
              const isActive = option.label === tripPlan.label && !isCustomSchedule;

              return (
                <TouchableOpacity
                  key={option.id}
                  style={[styles.scheduleOption, isActive && styles.scheduleOptionActive]}
                  onPress={() => handleSelectScheduleOption(option)}
                  activeOpacity={0.8}
                >
                  <MaterialIcons
                    name={option.mode === 'now' ? 'bolt' : 'schedule'}
                    size={18}
                    color={isActive ? '#111111' : '#6B7280'}
                  />
                  <Text style={[styles.scheduleOptionText, isActive && styles.scheduleOptionTextActive]}>
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {/* Personalizar */}
            <TouchableOpacity
              style={[styles.scheduleOption, isCustomSchedule && styles.scheduleOptionActive]}
              onPress={() => setIsCustomSchedule((prev) => !prev)}
              activeOpacity={0.8}
            >
              <MaterialIcons
                name="event"
                size={18}
                color={isCustomSchedule ? '#111111' : '#6B7280'}
              />
              <Text style={[styles.scheduleOptionText, isCustomSchedule && styles.scheduleOptionTextActive]}>
                Personalizar
              </Text>
              <MaterialIcons
                name={isCustomSchedule ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
                size={18}
                color="#6B7280"
              />
            </TouchableOpacity>

            {isCustomSchedule && (
              <View style={styles.customScheduleSection}>
                <TouchableOpacity
                  style={styles.customScheduleRow}
                  onPress={() => {
                    if (Platform.OS === 'android') {
                      setShowDatePicker(true);
                    } else {
                      setShowDatePicker((prev) => !prev);
                      setShowTimePicker(false);
                    }
                  }}
                  activeOpacity={0.7}
                >
                  <MaterialIcons name="calendar-today" size={18} color="#6B7280" />
                  <Text style={styles.customScheduleRowLabel}>Fecha</Text>
                  <Text style={styles.customScheduleRowValue}>{formatCustomDateLabel(customScheduleDate)}</Text>
                  <MaterialIcons name="chevron-right" size={18} color="#bbb" />
                </TouchableOpacity>

                {showDatePicker && Platform.OS === 'ios' && (
                  <DateTimePicker
                    value={customScheduleDate}
                    mode="date"
                    display="compact"
                    minimumDate={new Date()}
                    onChange={handleCustomDateChange}
                    locale="es-MX"
                  />
                )}

                <TouchableOpacity
                  style={styles.customScheduleRow}
                  onPress={() => {
                    if (Platform.OS === 'android') {
                      setShowTimePicker(true);
                    } else {
                      setShowTimePicker((prev) => !prev);
                      setShowDatePicker(false);
                    }
                  }}
                  activeOpacity={0.7}
                >
                  <MaterialIcons name="access-time" size={18} color="#6B7280" />
                  <Text style={styles.customScheduleRowLabel}>Hora</Text>
                  <Text style={styles.customScheduleRowValue}>{formatCustomTimeLabel(customScheduleDate)}</Text>
                  <MaterialIcons name="chevron-right" size={18} color="#bbb" />
                </TouchableOpacity>

                {showTimePicker && Platform.OS === 'ios' && (
                  <DateTimePicker
                    value={customScheduleDate}
                    mode="time"
                    display="compact"
                    onChange={handleCustomTimeChange}
                    locale="es-MX"
                  />
                )}

                <TouchableOpacity
                  style={styles.customScheduleApplyButton}
                  onPress={handleConfirmCustomSchedule}
                  activeOpacity={0.85}
                >
                  <Text style={styles.customScheduleApplyText}>Aplicar horario</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Android native pickers */}
            {showDatePicker && Platform.OS === 'android' && (
              <DateTimePicker
                value={customScheduleDate}
                mode="date"
                minimumDate={new Date()}
                onChange={handleCustomDateChange}
                locale="es-MX"
              />
            )}
            {showTimePicker && Platform.OS === 'android' && (
              <DateTimePicker
                value={customScheduleDate}
                mode="time"
                onChange={handleCustomTimeChange}
                locale="es-MX"
              />
            )}

            <TouchableOpacity
              style={styles.scheduleCloseButton}
              onPress={() => {
                setIsScheduleModalVisible(false);
                setIsCustomSchedule(false);
              }}
              activeOpacity={0.85}
            >
              <Text style={styles.scheduleCloseButtonText}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <SavedPlacesSheet
        visible={isSavedPlacesSheetVisible}
        onClose={() => setIsSavedPlacesSheetVisible(false)}
        onSelectPlace={handleSelectSavedPlace}
      />

      <SavePlaceModal
        visible={saveModalVisible}
        defaultLabel={pendingSavePlace?.defaultLabel ?? ''}
        address={pendingSavePlace?.address ?? ''}
        isSaving={isSavingPlace}
        saveError={savePlaceError}
        onConfirm={handleConfirmSave}
        onClose={() => { setSaveModalVisible(false); setPendingSavePlace(null); setSavePlaceError(null); }}
      />

    </SafeAreaView>
  );
};

export default DestinationSearch;
