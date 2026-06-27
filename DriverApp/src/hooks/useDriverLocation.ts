import { useState, useRef, useEffect, useCallback, RefObject } from 'react';
import { Platform, PermissionsAndroid, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Geolocation from '@react-native-community/geolocation';
import MapView from 'react-native-maps';
import { updateDriverCar } from '../services/amplifyDataService';
import { Car } from '../types';
import { haversineDistanceKm } from '../utils/locationUtils';
import { APP_CONFIG } from '../config/appConfig';

/** SCRUM-142: Lecturas GPS con accuracy mayor a este valor se descartan (metros) */
const GPS_ACCURACY_THRESHOLD_M = 250;

/** Clave de AsyncStorage para cachear la última ubicación conocida del conductor */
export const LAST_LOCATION_KEY = '@godeluxe/driver_last_location';

export type DriverLocation = {
    latitude: number;
    longitude: number;
    heading?: number | null;
};

/** Persiste la última ubicación válida localmente (estilo Uber/DiDi) */
const saveLastLocation = (loc: DriverLocation) => {
    AsyncStorage.setItem(LAST_LOCATION_KEY, JSON.stringify(loc)).catch(() => { });
};

/** Lee la última ubicación cacheada. Devuelve null si no existe. */
const loadLastLocation = async (): Promise<DriverLocation | null> => {
    try {
        const raw = await AsyncStorage.getItem(LAST_LOCATION_KEY);
        return raw ? (JSON.parse(raw) as DriverLocation) : null;
    } catch {
        return null;
    }
};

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

export function useDriverLocation(car: Car | null, setCar: (car: Car | null) => void, mapRef: RefObject<MapView | null>, _driverId?: string) {
    const [currentLocation, setCurrentLocation] = useState<DriverLocation | null>(null);
    const [hasLocationPermission, setHasLocationPermission] = useState(Platform.OS !== 'android');
    // SCRUM-141: true cuando el conductor denegó el permiso con "No preguntar más"
    const [locationPermissionDenied, setLocationPermissionDenied] = useState(false);

    const hasCenteredOnGpsRef = useRef(false);
    const lastSyncRef = useRef<number>(0);
    const lastSyncedLocationRef = useRef<DriverLocation | null>(null);

    const applyCurrentLocation = useCallback((loc: DriverLocation) => {
        setCurrentLocation(loc);
        saveLastLocation(loc);
        return loc;
    }, []);

    const refreshCurrentLocation = useCallback((): Promise<DriverLocation | null> => {
        if (!hasLocationPermission) {
            return Promise.resolve(null);
        }

        return new Promise((resolve) => {
            Geolocation.getCurrentPosition(
                (position) => {
                    const { latitude, longitude, heading } = position.coords;
                    resolve(applyCurrentLocation({ latitude, longitude, heading }));
                },
                () => resolve(null),
                {
                    enableHighAccuracy: true,
                    timeout: 12000,
                    maximumAge: 10000,
                },
            );
        });
    }, [applyCurrentLocation, hasLocationPermission]);

     
    // ── Al montar: carga la última ubicación cacheada (técnica Uber/DiDi) ──
    // Esto permite que el mapa arranque instantáneamente en la posición correcta
    // mientras el GPS en vivo converge, evitando el salto desde DEFAULT_REGION.
    useEffect(() => {
        loadLastLocation().then((cached) => {
            if (cached && !hasCenteredOnGpsRef.current) {
                applyCurrentLocation(cached);
                // Pre-centra el mapa en la última posición conocida SIN animación
                // (ya estamos en la posición correcta desde el primer frame)
                mapRef.current?.animateToRegion(
                    {
                        latitude: cached.latitude,
                        longitude: cached.longitude,
                        latitudeDelta: 0.03,
                        longitudeDelta: 0.03,
                    },
                    0,
                );
            }
        });
    }, [applyCurrentLocation, mapRef]);

    const [showLocationDisclosure, setShowLocationDisclosure] = useState(false);

    useEffect(() => {
        const checkExistingPermission = async () => {
            if (Platform.OS === 'android') {
                const hasFine = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
                if (hasFine) {
                    setHasLocationPermission(true);
                } else {
                    // Si no está concedido, mostramos la divulgación prominente (exigido por Google Play)
                    setShowLocationDisclosure(true);
                }
            } else {
                // iOS: el mapa solicita permiso nativamente
                setHasLocationPermission(true);
            }
        };

        const timer = setTimeout(() => {
            checkExistingPermission().catch((err) => {
                void 0;
            });
        }, 500);

        return () => clearTimeout(timer);
    }, []);

    const handleAcceptLocationDisclosure = async () => {
        setShowLocationDisclosure(false);
        try {
            const { granted, denied } = await requestLocationPermission();
            setHasLocationPermission(granted);
            setLocationPermissionDenied(denied);
            
            // Si concede ubicación fine y es Android 10+ (API 29+), solicitamos segundo plano para rastreo continuo.
            if (granted && Platform.OS === 'android' && Platform.Version >= 29) {
                await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION);
            }
        } catch (err) {
            void 0;
        }
    };

    const handleDeclineLocationDisclosure = () => {
        setShowLocationDisclosure(false);
        setLocationPermissionDenied(true);
    };

    const carIdRef = useRef(car?.id);
    useEffect(() => {
        carIdRef.current = car?.id;
    }, [car?.id]);

    useEffect(() => {
        if (!hasLocationPermission) return;

        // Configuración nativa de Geolocation para iOS/Android
        Geolocation.setRNConfiguration({
            skipPermissionRequests: false,
            authorizationLevel: 'always',
            locationProvider: 'auto'
        });

        const watchId = Geolocation.watchPosition(
            async (position) => {
                const { latitude, longitude, heading, accuracy } = position.coords;

                // SCRUM-142: descartar lecturas GPS con precision mayor al umbral
                if (accuracy != null && accuracy > GPS_ACCURACY_THRESHOLD_M) {
                    return;
                }

                const nextLocation = applyCurrentLocation({ latitude, longitude, heading });

                // Persiste la ubicación actual para el próximo arranque (técnica Uber/DiDi)
                saveLastLocation(nextLocation);

                if (!hasCenteredOnGpsRef.current) {
                    hasCenteredOnGpsRef.current = true;
                    mapRef.current?.animateToRegion(
                        {
                            latitude,
                            longitude,
                            latitudeDelta: 0.03,
                            longitudeDelta: 0.03,
                        },
                        0, // Snap instantly to location (no zoom-from-space animation)
                    );
                }

                const now = Date.now();
                const currentCarId = carIdRef.current;
                
                if (!currentCarId || now - lastSyncRef.current < APP_CONFIG.LOCATION.THROTTLE_MS) return;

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
                    const updatedCar = await updateDriverCar({ id: currentCarId, latitude, longitude, heading });
                    if (updatedCar) {
                        setCar(updatedCar);
                        lastSyncedLocationRef.current = nextLocation;
                    }
                } catch (error) {
                    void 0;
                }
            },
            (error) => {
                void 0;
            },
            {
                enableHighAccuracy: true,
                distanceFilter: 5, // Notifica cambios mayores a 5 metros
                interval: 5000,    // Android: update interval
                fastestInterval: 2000,
            }
        );

        return () => {
            Geolocation.clearWatch(watchId);
        };
    }, [applyCurrentLocation, hasLocationPermission, mapRef, setCar]); // Depende solo de los permisos, usa Refs para lo demás

    return {
        currentLocation,
        hasLocationPermission,
        locationPermissionDenied, // SCRUM-141
        showLocationDisclosure,
        handleAcceptLocationDisclosure,
        handleDeclineLocationDisclosure,
        refreshCurrentLocation,
    };
}
