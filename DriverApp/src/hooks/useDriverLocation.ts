import { useState, useRef, useEffect, RefObject } from 'react';
import { Platform, PermissionsAndroid, Linking } from 'react-native';
import MapView from 'react-native-maps';
import { updateDriverCar } from '../services/amplifyDataService';
import { reportDriverLocation } from '../services/goDeluxeApiService';
import { Car } from '../types';
import { haversineDistanceKm } from '../utils/locationUtils';

/** SCRUM-142: Lecturas GPS con accuracy mayor a este valor se descartan (metros) */
const GPS_ACCURACY_THRESHOLD_M = 50;

export type DriverLocation = {
    latitude: number;
    longitude: number;
    heading?: number | null;
};

import { APP_CONFIG } from '../config/appConfig';

/** SCRUM-141: Solicita permiso y retorna { granted, denied } */
const requestLocationPermission = async (): Promise<{ granted: boolean; denied: boolean }> => {
    if (Platform.OS === 'android') {
        const result = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
            {
                title: 'Permiso de ubicación requerido',
                message: 'goDeluxe necesita acceso a tu ubicación para mostrarte en el mapa y recibir viajes cercanos.',
                buttonPositive: 'Permitir',
                buttonNegative: 'No, gracias',
            },
        );
        const granted = result === PermissionsAndroid.RESULTS.GRANTED;
        const denied = result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN;
        return { granted, denied };
    }
    // iOS: el mapa de react-native-maps solicita permiso nativamente
    return { granted: true, denied: false };
};

/** SCRUM-141: Abre Ajustes del dispositivo para que el conductor habilite el GPS manualmente */
export function openLocationSettings(): void {
    Linking.openSettings();
}

export function useDriverLocation(car: Car | null, setCar: React.Dispatch<React.SetStateAction<Car | null>>, mapRef: RefObject<MapView | null>, driverId?: string) {
    const [currentLocation, setCurrentLocation] = useState<DriverLocation | null>(null);
    const [hasLocationPermission, setHasLocationPermission] = useState(Platform.OS !== 'android');
    // SCRUM-141: true cuando el conductor denegó el permiso con "No preguntar más"
    const [locationPermissionDenied, setLocationPermissionDenied] = useState(false);

    const hasCenteredOnGpsRef = useRef(false);
    const lastSyncRef = useRef<number>(0);
    const lastSyncedLocationRef = useRef<DriverLocation | null>(null);
    /** Timestamp del último reporte exitoso a Redis (intervalo independiente de DynamoDB) */
    const lastRedisReportRef = useRef<number>(0);

    useEffect(() => {
        (async () => {
            const { granted, denied } = await requestLocationPermission();
            setHasLocationPermission(granted);
            setLocationPermissionDenied(denied);
        })();
    }, []);

    const handleUserLocationChange = async (event: any) => {
        const { latitude, longitude, heading, accuracy } = event.nativeEvent.coordinate;

        // SCRUM-142: descartar lecturas GPS con precision mayor al umbral
        if (accuracy != null && accuracy > GPS_ACCURACY_THRESHOLD_M) {
            return;
        }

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
                0,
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
            const updatedCar = await updateDriverCar({ id: car.id, latitude, longitude, heading });
            if (updatedCar) {
                setCar(updatedCar);
                lastSyncedLocationRef.current = nextLocation;
            }
        } catch (error) {
            console.warn('Error updating car location (Amplify)', error);
        }

        // ── Reporte a Redis (nueva infra) — fire & forget, sin bloquear UI ──────
        // Intervalo independiente: 30s (documentación oficial GoDeluxe)
        if (driverId) {
            const timeSinceRedis = now - lastRedisReportRef.current;
            if (timeSinceRedis >= APP_CONFIG.REST_API.LOCATION_REPORT_INTERVAL_MS) {
                lastRedisReportRef.current = now;
                void reportDriverLocation(driverId, latitude, longitude);
            }
        }
    };

    return {
        currentLocation,
        hasLocationPermission,
        locationPermissionDenied, // SCRUM-141
        handleUserLocationChange,
    };
}

