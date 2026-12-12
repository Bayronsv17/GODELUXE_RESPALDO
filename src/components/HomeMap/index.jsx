import React, { memo, useEffect } from 'react';
import { View, Text, Image, ActivityIndicator, TouchableOpacity } from 'react-native';
import MapView, { PROVIDER_GOOGLE, Marker } from 'react-native-maps';
import IonIcons from 'react-native-vector-icons/Ionicons';
import MapViewDirections from 'react-native-maps-directions';
import { getMarkerIcon, getCarTypeName } from '../../utils/markerIcons';
import { GOOGLE_MAPS_API_KEY } from '../../config/env';
import styles from './styles';
import { useHomeMapLogic } from './useHomeMapLogic';

/**
 * Región inicial de fallback: Tepic, Nayarit, México.
 * Se usa mientras el GPS no ha resuelto en el primer mount del mapa.
 */
const FALLBACK_REGION = {
    latitude: 21.5026,
    longitude: -104.8951,
    latitudeDelta: 0.05,
    longitudeDelta: 0.05,
};

/**
 * Marker memoizado — evita re-render si el coche no cambió.
 * tracksViewChanges={false} es CRÍTICO en Android: sin esto react-native-maps
 * re-dibuja el marker en cada frame y deja "fantasmas" apilados.
 */
const CarMarker = memo(({ car, isSelected, onPress }) => (
    <Marker
        key={car.id}
        identifier={car.id}
        coordinate={{
            latitude: car.latitude,
            longitude: car.longitude,
        }}
        title={getCarTypeName(car.type)}
        description={`Tipo: ${car.type}`}
        rotation={car.heading}
        anchor={{ x: 0.5, y: 0.5 }}
        tracksViewChanges={false}
        onPress={onPress}
    >
        <Image
            source={getMarkerIcon(car.type)}
            style={isSelected ? styles.markerImageSelected : styles.markerImage}
            resizeMode="contain"
            fadeDuration={0}
        />
    </Marker>
));

const UserLocationMarker = memo(({ coordinate }) => {
    const [tracksView, setTracksView] = React.useState(true);

    React.useEffect(() => {
        const t = setTimeout(() => setTracksView(false), 100);
        return () => clearTimeout(t);
    }, []);

    return (
        <Marker
            coordinate={coordinate}
            identifier="go-deluxe-user-location"
            anchor={{ x: 0.5, y: 0.9 }}
            tracksViewChanges={tracksView}
            zIndex={1000}
        >
            <View style={styles.userMarkerContainer}>
                <View style={styles.userMarkerAuraOuter} />
                <View style={styles.userMarkerAuraInner} />

                <View style={styles.userMarkerBadge}>
                    <View style={styles.userMarkerAccentDot} />
                    <Text style={styles.userMarkerMonogram}>GO</Text>
                    <View style={styles.userMarkerIconWrap}>
                        <IonIcons name="star" size={12} color="#111111" />
                    </View>
                </View>

                <View style={styles.userMarkerTail} />
                <View style={styles.userMarkerShadow} />
            </View>
        </Marker>
    );
});

/**
 * Sin coches mock: el mapa solo muestra conductores reales.
 * Las pantallas que no pasen `cars` renderizan el mapa sin marcadores.
 */
const EMPTY_CARS = [];

const HomeMap = ({ 
    cars = EMPTY_CARS,
    realTimeEnabled = false,
    realTimeServerUrl = null,
    origin = null, 
    destination = null,
    showRoute = false,
    routeStrokeWidth = 5,
    routeStrokeColor = "#3b82f6",
    userRegion = null,   // { latitude, longitude, latitudeDelta, longitudeDelta }
    isLocating = false,  // muestra overlay mientras obtiene GPS
    followUser = false,
    onMapPress = null,
    onRecenterReady = null,     // expone recenterRoute (fit ruta completa)
    onFocusOriginReady = null,  // expone focusOrigin (centrar en origen/usuario)
    onLocateMeReady = null,     // expone locateUser (botón GPS)
    onUserLocationCoordinateChange = null,
    routeBottomPadding = 300, // padding inferior para fitToCoordinates (ajustar a la altura del BottomSheet)
    driverMarker = null,      // { latitude, longitude, name, description } — marcador del conductor en tiempo real
    showBrandUserMarker = false,
}) => {
    const {
      mapRef,
      error,
      setError,
      selectedMarkerId,
      setSelectedMarkerId,
      displayCars,
      handleMapError,
      handleDirectionsReady,
      handleDirectionsError,
      recenterRoute,
      focusOrigin,
      locateUser,
      onUserLocationChange,
    } = useHomeMapLogic({
      cars,
      realTimeEnabled,
      realTimeServerUrl,
      showRoute,
      origin,
      destination,
      userRegion,
      followUser,
      routeBottomPadding,
            onUserLocationCoordinateChange,
    });

    // Exponer funciones de cámara al componente padre
    useEffect(() => {
      if (onRecenterReady && recenterRoute) {
        onRecenterReady(recenterRoute);
      }
    }, [recenterRoute, onRecenterReady]);

    useEffect(() => {
      if (onFocusOriginReady && focusOrigin) {
        onFocusOriginReady(focusOrigin);
      }
    }, [focusOrigin, onFocusOriginReady]);

    useEffect(() => {
      if (onLocateMeReady && locateUser) {
        onLocateMeReady(locateUser);
      }
    }, [locateUser, onLocateMeReady]);

    return (
        <View style={styles.container}>
            {error && (
                <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{error}</Text>
                </View>
            )}

            {/* Overlay de carga GPS — se oculta cuando llega la ubicación */}
            {isLocating && (
                <View style={styles.locatingOverlay}>
                    <ActivityIndicator size="small" color="#333" />
                    <Text style={styles.locatingText}>Obteniendo ubicación...</Text>
                </View>
            )}

            {showBrandUserMarker && userRegion && (
                <TouchableOpacity
                    style={styles.locateButton}
                    onPress={() => locateUser(userRegion)}
                    activeOpacity={0.88}
                    accessibilityRole="button"
                    accessibilityLabel="Centrar mapa en mi ubicación"
                >
                    <View style={styles.locateButtonIconWrap}>
                        <IonIcons name="navigate" size={16} color="#111111" />
                    </View>
                    <Text style={styles.locateButtonText}>Mi lugar</Text>
                </TouchableOpacity>
            )}

<MapView
                ref={mapRef}
                provider={PROVIDER_GOOGLE}
                style={styles.map}
                initialRegion={userRegion ?? FALLBACK_REGION}
                onError={handleMapError}
                onPress={(e) => onMapPress && onMapPress(e.nativeEvent.coordinate)}
                loadingEnabled={true}
                loadingIndicatorColor="#333"
                loadingBackgroundColor="#E8E3DC"
                showsUserLocation={!showBrandUserMarker}
                showsMyLocationButton={!showBrandUserMarker}
                followsUserLocation={false}    // control manual vía animateToRegion
                onUserLocationChange={onUserLocationChange}
                zoomEnabled={true}
                scrollEnabled={true}
                mapPadding={{top: 0, right: 0, bottom: 0, left: 0}}
            >
                {showBrandUserMarker && userRegion && (
                    <UserLocationMarker
                        coordinate={{
                            latitude: userRegion.latitude,
                            longitude: userRegion.longitude,
                        }}
                    />
                )}

                {/* Renderizar la ruta si showRoute es true y hay origen y destino */}
                {showRoute && origin && destination && (
                    <MapViewDirections
                        origin={origin}
                        destination={destination}
                        apikey={GOOGLE_MAPS_API_KEY}
                        strokeWidth={routeStrokeWidth}
                        strokeColor={routeStrokeColor}
                        onReady={handleDirectionsReady}
                        onError={handleDirectionsError}
                        optimizeWaypoints={true}
                        precision="high"
                    />
                )}

                {/* Marcador de Origen (si existe) */}
                {origin && (
                    <Marker
                        coordinate={origin}
                        title="Origen"
                        description="Punto de partida"
                        pinColor="green"
                    />
                )}

                {/* Marcador de Destino (si existe) */}
                {destination && (
                    <Marker
                        coordinate={destination}
                        title="Destino"
                        description="Punto de llegada"
                        pinColor="red"
                    />
                )}

                {/* Marcadores de coches — memoizados para evitar ghost markers en Android */}
                {displayCars && displayCars.map((car) => (
                    <CarMarker
                        key={car.id}
                        car={car}
                        isSelected={selectedMarkerId === car.id}
                        onPress={() => setSelectedMarkerId(car.id)}
                    />
                ))}

                {/* Marcador del conductor en tiempo real (ActiveTripScreen) */}
                {driverMarker && (
                    <Marker
                        coordinate={{ latitude: driverMarker.latitude, longitude: driverMarker.longitude }}
                        title={driverMarker.name}
                        description={driverMarker.description}
                        rotation={driverMarker.heading ?? 0}
                        anchor={{ x: 0.5, y: 0.5 }}
                        tracksViewChanges={false}
                    >
                        <Image
                            source={getMarkerIcon(driverMarker.vehicleType)}
                            style={styles.markerImage}
                            resizeMode="contain"
                            fadeDuration={0}
                        />
                    </Marker>
                )}
            </MapView>
        </View>
    );
};

export default HomeMap;