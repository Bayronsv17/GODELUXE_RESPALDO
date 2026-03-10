import { useState, useRef, useEffect, RefObject } from 'react';
import { Platform, PermissionsAndroid } from 'react-native';
import MapView from 'react-native-maps';
import { client } from '../services/amplifyConfig';
import { updateCar } from '../graphql/mutations';
import { Car } from '../types';
import { haversineDistanceKm } from '../utils/locationUtils';

export type DriverLocation = {
    latitude: number;
    longitude: number;
    heading?: number | null;
};

import { APP_CONFIG } from '../config/appConfig';

const requestLocationPermission = async () => {
    if (Platform.OS === 'android') {
        const granted = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
    }
    return true;
};

export function useDriverLocation(car: Car | null, setCar: React.Dispatch<React.SetStateAction<Car | null>>, mapRef: RefObject<MapView | null>) {
    const [currentLocation, setCurrentLocation] = useState<DriverLocation | null>(null);
    const [hasLocationPermission, setHasLocationPermission] = useState(Platform.OS !== 'android');

    const hasCenteredOnGpsRef = useRef(false);
    const lastSyncRef = useRef<number>(0);
    const lastSyncedLocationRef = useRef<DriverLocation | null>(null);

    useEffect(() => {
        (async () => {
            const granted = await requestLocationPermission();
            setHasLocationPermission(granted);
        })();
    }, []);

    const handleUserLocationChange = async (event: any) => {
        const { latitude, longitude, heading } = event.nativeEvent.coordinate;
        const nextLocation = { latitude, longitude, heading };
        setCurrentLocation(nextLocation);

        if (!hasCenteredOnGpsRef.current) {
            hasCenteredOnGpsRef.current = true;
            mapRef.current?.animateToRegion(
                {
                    latitude,
                    longitude,
                    latitudeDelta: 0.03,
                    longitudeDelta: 0.03,
                },
                500,
            );
        }

        const now = Date.now();
        if (!car || now - lastSyncRef.current < APP_CONFIG.LOCATION.THROTTLE_MS) return;

        const lastSynced = lastSyncedLocationRef.current;
        if (lastSynced) {
            const deltaKm = haversineDistanceKm(
                lastSynced.latitude,
                lastSynced.longitude,
                nextLocation.latitude,
                nextLocation.longitude,
            );
            const headingDelta = Math.abs((nextLocation.heading ?? 0) - (lastSynced.heading ?? 0));
            if (deltaKm < APP_CONFIG.LOCATION.MIN_DELTA_METERS && headingDelta < APP_CONFIG.LOCATION.HEADING_MIN_DELTA_DEGREES) {
                return;
            }
        }

        lastSyncRef.current = now;

        try {
            const { data }: any = await client.graphql({
                query: updateCar,
                variables: {
                    input: { id: car.id, latitude, longitude, heading },
                },
            });
            if (data?.updateCar) {
                setCar(data.updateCar);
                lastSyncedLocationRef.current = nextLocation;
            }
        } catch (error) {
            console.warn('Error updating car location', error);
        }
    };

    return {
        currentLocation,
        hasLocationPermission,
        handleUserLocationChange,
    };
}
