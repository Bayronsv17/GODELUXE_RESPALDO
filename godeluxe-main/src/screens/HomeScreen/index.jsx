import React, { useRef, useMemo } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import BottomSheet from '@gorhom/bottom-sheet';

import HomeMap from '../../components/HomeMap';
import HomeSearch from '../../components/HomeSearch';
import { useUserLocation } from '../../hooks/useUserLocation';
import { useCars } from '../../hooks/useCars';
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
const HomeScreen = ({ onSearchPress, origin: propOrigin = null, destination: propDestination = null, showRoute = false, onMapPress = null, onSelectPlace: onSelectPlaceProp = null }) => {
    const bottomSheetRef = useRef(null);
    const [origin, setOrigin] = React.useState(propOrigin);
    const [destination, setDestination] = React.useState(propDestination);
    const snapPoints = useMemo(() => ['30%', '52%'], []);

    // Ubicación real del dispositivo
    const { userLocation, isLocating } = useUserLocation();

    // Vehículos en tiempo real vía AppSync subscription (reemplaza el mock)
    const { cars } = useCars();

    // Sincronizar props externos (RideBookingFlow) con el estado local
    React.useEffect(() => setOrigin(propOrigin), [propOrigin]);
    React.useEffect(() => setDestination(propDestination), [propDestination]);

    return (
        <GestureHandlerRootView style={styles.root}>
            {/* Mapa ocupa toda la pantalla */}
            <HomeMap
                cars={cars}
                userRegion={userLocation}
                isLocating={isLocating}
                origin={origin}
                destination={destination}
                onMapPress={onMapPress}
                showRoute={showRoute}
            />

            {/* Sheet flota sobre el mapa — @gorhom lo renderiza en capa superior */}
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
                />
            </BottomSheet>
        </GestureHandlerRootView>
    );
};

export default HomeScreen;
