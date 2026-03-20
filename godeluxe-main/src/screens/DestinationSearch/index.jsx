import React, { useCallback, useEffect, useMemo, useRef, useState, memo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { GOOGLE_MAPS_API_KEY } from '../../config/env';
import { useRecentTrips } from '../../hooks/useRecentTrips';
import styles from './styles';
import Header from '../../components/Header';

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------
const PLACES_AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const PLACES_DETAILS_URL      = 'https://places.googleapis.com/v1/places/';
const CACHE_DURATION          = 5 * 60 * 1000; // 5 min
const DEBOUNCE_MS             = 250;

/** RECENT_SEARCHES eliminado: reemplazado por useRecentTrips (DynamoDB) */

const QUICK_ACTIONS = [
  { id: 'city',  icon: 'language',   label: 'Buscar en otra ciudad' },
  { id: 'map',   icon: 'pin-drop',   label: 'Marcar en el mapa'    },
  { id: 'saved', icon: 'star-border', label: 'Lugares guardados'   },
];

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

const fetchAutocomplete = async (input, sessionToken) => {
  const cacheKey = `${input.toLowerCase()}-${sessionToken}`;
  const cached   = autocompleteCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_DURATION) return cached.data;

  const response = await fetch(PLACES_AUTOCOMPLETE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY },
    body: JSON.stringify({
      input,
      languageCode: 'es',
      sessionToken,
      includedPrimaryTypes: ['street_address', 'route', 'locality', 'sublocality'],
    }),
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
const RecentRow = memo(({ item, onPress }) => (
  <TouchableOpacity style={styles.listRow} onPress={() => onPress(item)} activeOpacity={0.6}>
    <View style={styles.listIconWrap}>
      <MaterialIcons name="access-time" size={20} color="#555" />
    </View>
    <View style={styles.listTextWrap}>
      <Text style={styles.listTitle} numberOfLines={1}>{item.title}</Text>
      <Text style={styles.listSubtitle} numberOfLines={1}>{item.subtitle}</Text>
    </View>
    <Text style={styles.distanceText}>{item.distance}</Text>
  </TouchableOpacity>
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

const DestinationSearch = ({ onSearchComplete, onBack, onQuickAction, mapMark = null, onCancelMark = null }) => {
  const [activeField,       setActiveField]       = useState('destination');
  const [fromText,          setFromText]          = useState('');
  const [destinationText,   setDestinationText]   = useState('');
  const [originDetails,     setOriginDetails]     = useState(null);
  const [destinationDetails,setDestinationDetails]= useState(null);
  const [suggestions,       setSuggestions]       = useState([]);
  const [isLoading,         setIsLoading]         = useState(false);

  // Recientes reales desde DynamoDB via owner-auth
  const { recentItems } = useRecentTrips(5);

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
  }, [mapMark]);

  const originRef      = useRef(null);
  const destinationRef = useRef(null);
  const sessionToken   = useRef(generateSessionToken());
  const suppressRef    = useRef(false);
  const debounceRef    = useRef(null);

  // Texto activo según el campo enfocado
  const activeText = activeField === 'origin' ? fromText : destinationText;

  // Autocomplete con debounce cada vez que cambia el texto activo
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
        const results = await fetchAutocomplete(activeText.trim(), sessionToken.current);
        setSuggestions(results);
      } catch {
        setSuggestions([]);
      } finally {
        setIsLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(debounceRef.current);
  }, [activeText]);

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
      }
    );
  }, [originDetails, destinationDetails, onSearchComplete]);

  const canSearch = originDetails && destinationDetails;

  // Lista dinámica: sugerencias || recientes (reales) + acciones
  const listData = useMemo(() => {
    if (suggestions.length > 0)
      return suggestions.map((s) => ({ ...s, _type: 'suggestion' }));
    return [
      ...recentItems.map((r) => ({ ...r, _type: 'recent' })),
      ...QUICK_ACTIONS.map((a)  => ({ ...a, _type: 'action'  })),
    ];
  }, [suggestions, recentItems]);

  const handleQuickAction = useCallback((item) => {
    // Pass which field is active so parent knows what to mark
    onQuickAction?.(item.id, activeField);
  }, [onQuickAction, activeField]);

  const renderItem = useCallback(({ item }) => {
    if (item._type === 'suggestion') return <SuggestionRow item={item} onPress={handleSelectSuggestion} />;
    if (item._type === 'recent')     return <RecentRow     item={item} onPress={handleSelectRecent}    />;
    return <ActionRow item={item} onPress={handleQuickAction} />;
  }, [handleSelectSuggestion, handleSelectRecent, handleQuickAction]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>

      <Header title="Planea tu viaje" onBack={onBack} />
      {/* ── Chips ── */}
      <View style={styles.chipsRow}>
        <TouchableOpacity style={styles.chip} activeOpacity={0.7}>
          <MaterialIcons name="access-time" size={15} color="#1c1c1c" />
          <Text style={styles.chipText}>Ahora</Text>
          <MaterialIcons name="keyboard-arrow-down" size={16} color="#1c1c1c" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.chip} activeOpacity={0.7}>
          <MaterialIcons name="person-outline" size={15} color="#1c1c1c" />
          <Text style={styles.chipText}>Para mí</Text>
          <MaterialIcons name="keyboard-arrow-down" size={16} color="#1c1c1c" />
        </TouchableOpacity>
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
      {isLoading ? (
        <ActivityIndicator style={styles.loader} color="#1c1c1c" />
      ) : (
        <FlatList
          data={listData}
          keyExtractor={(item) => item.id ?? item.place_id}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={ListSeparator}
        />
      )}


    </SafeAreaView>
  );
};

export default DestinationSearch;
