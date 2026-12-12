import React, { useRef, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import BottomSheet from '@gorhom/bottom-sheet';

import HomeMap from '../../components/HomeMap';
import HomeSearch from '../../components/HomeSearch';
import ScheduledRidesBanner from '../../components/ScheduledRidesBanner';
import { useScheduledRides } from '../../hooks/useScheduledRides';
import { useUserLocation } from '../../hooks/useUserLocation';
import { useCars } from '../../hooks/useCars';
import { useRecentTrips } from '../../hooks/useRecentTrips';
import { useAuthStore } from '../../store/useAuthStore';
import { useTripInsightsContext } from '../../providers/TripInsightsProvider';
import styles from './styles';

/**
 * Pantalla principal.
 * Arquitectura: mapa full-screen + BottomSheet flotando encima.
 *
 * architecture.md: hooks separados de UI — useUserLocation aislado.
 * performance.md:  nearbyCars con useMemo — no se recalcula en cada render.
 *
 * @param {{ onSearchPress: () => void }} props
 */
const HomeScreen = ({ onSearchPress, origin: propOrigin = null, destination: propDestination = null, showRoute = false, onMapPress = null, onSelectPlace: onSelectPlaceProp = null, showBottomSheet = true, onScheduledRideReady = null, onViewAcceptedTrip = null, showScheduledBanner = true }) => {
    const bottomSheetRef = useRef(null);
    const [origin, setOrigin] = React.useState(propOrigin);
    const [destination, setDestination] = React.useState(propDestination);
    const snapPoints = useMemo(() => ['36%', '70%'], []);

    // Ubicación real del dispositivo
    const { userLocation, isLocating } = useUserLocation();

    // Vehículos cercanos vía REST polling (cada 15s) usando la ubicación actual
    const { cars } = useCars(userLocation);
    const user = useAuthStore((s) => s.user);
    const { recentItems } = useRecentTrips();
    const { insights } = useTripInsightsContext();
    const { upcomingRides, readyRides, acceptedRides, isLoading: isLoadingScheduled, dismissRide } = useScheduledRides();

    const recentDestination = useMemo(() => {
        const latest = recentItems[0]?.destCoords;
        if (!latest) return null;

        return {
            latitude: latest.latitude,
            longitude: latest.longitude,
            displayName: latest.displayName,
            formattedAddress: latest.formattedAddress,
        };
    }, [recentItems]);

    const homeShortcut = useMemo(() => {
        if (origin?.latitude && origin?.longitude) {
            return {
                latitude: origin.latitude,
                longitude: origin.longitude,
                displayName: origin.displayName ?? 'Mi ubicación',
                formattedAddress: origin.formattedAddress ?? 'Origen actual',
            };
        }

        if (userLocation?.latitude && userLocation?.longitude) {
            return {
                latitude: userLocation.latitude,
                longitude: userLocation.longitude,
                displayName: 'Mi ubicación',
                formattedAddress: 'Ubicación actual',
            };
        }

        return null;
    }, [origin, userLocation]);

    const profileSummary = useMemo(() => {
        const completedTrips = insights.completedTrips;

        if (!completedTrips) {
            return user?.username ? `Hola, ${user.username}` : 'Sin viajes recientes';
        }

        return `${completedTrips} viajes completados`;
    }, [insights, user]);

    // Sincronizar props externos (RideBookingFlow) con el estado local
    React.useEffect(() => setOrigin(propOrigin), [propOrigin]);
    React.useEffect(() => setDestination(propDestination), [propDestination]);

    return (
        <GestureHandlerRootView style={styles.root}>
            {showScheduledBanner && (
                <ScheduledRidesBanner
                    upcomingRides={upcomingRides}
                    readyRides={readyRides}
                    acceptedRides={acceptedRides}
                    isLoading={isLoadingScheduled}
                    onDismissRide={dismissRide}
                    onConfirmReady={(ride) => onScheduledRideReady?.(ride)}
                    onViewAcceptedTrip={(ride) => onViewAcceptedTrip?.(ride)}
                />
            )}
            <View style={[styles.mapContainer, StyleSheet.absoluteFillObject]}>
                <HomeMap
                    cars={cars}
                    userRegion={userLocation}
                    isLocating={isLocating}
                    showBrandUserMarker
                    origin={origin}
                    destination={destination}
                    onMapPress={onMapPress}
                    showRoute={showRoute}
                />
            </View>

            {showBottomSheet && (
                <BottomSheet
                    ref={bottomSheetRef}
                    snapPoints={snapPoints}
                    index={0}
                    enablePanDownToClose={false}
                    handleIndicatorStyle={styles.indicator}
                    backgroundStyle={styles.sheetBackground}
                >
                    <HomeSearch
                        onPress={onSearchPress}
                        onSelectPlace={(type, coords) => {
                            // Update local state
                            if (type === 'origin') setOrigin(coords);
                            else setDestination(coords);
                            // Forward to parent flow handler if provided
                            if (onSelectPlaceProp) onSelectPlaceProp(type, coords);
                            // Close sheet to show map — snap to first point
                            if (bottomSheetRef.current && bottomSheetRef.current.snapToIndex) {
                                try { bottomSheetRef.current.snapToIndex(0); } catch (e) {}
                            }
                        }}
                        origin={origin}
                        destination={destination}
                        recentDestination={recentDestination}
                        homeShortcut={homeShortcut}
                        profileSummary={profileSummary}
                    />
                </BottomSheet>
            )}
        </GestureHandlerRootView>
    );
};

export default HomeScreen;
