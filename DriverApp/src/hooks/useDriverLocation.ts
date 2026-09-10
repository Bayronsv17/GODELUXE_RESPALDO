import { useState, useRef, useEffect, useCallback, RefObject } from 'react';
import { Platform, PermissionsAndroid, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Geolocation from '@react-native-community/geolocation';
import MapView from 'react-native-maps';
import { Car } from '../types';
import { haversineDistanceKm } from '../utils/locationUtils';
import { APP_CONFIG } from '../config/appConfig';

/** Lecturas GPS con accuracy mayor a este valor se descartan (metros). */
export const GPS_ACCURACY_THRESHOLD_M = 250;

/** Clave de AsyncStorage para cachear la última ubicación conocida del conductor. */
export const LAST_LOCATION_KEY = '@godeluxe/driver_last_location';

/**
 * Coordenada que puede provenir de GPS o de la caché local.
 *
 * `timestamp` representa cuándo se tomó la lectura GPS y `accuracy` su margen
 * de error en metros. Ambos son opcionales para poder leer cachés creadas por
 * versiones anteriores de la app.
 */
export type DriverLocation = {
    latitude: number;
    longitude: number;
    heading?: number | null;
    accuracy?: number | null;
    timestamp?: number;
};

/** Ubicación que viene de una lectura GPS válida de la sesión actual. */
export type LiveDriverLocation = DriverLocation & {
    accuracy: number | null;
    timestamp: number;
};

/** Ubicación persistida que sólo se usa para centrar el mapa al arrancar. */
export type CachedDriverLocation = DriverLocation & {
    cachedAt?: number;
};

type GeolocationSnapshot = {
    coords: {
        latitude: number;
        longitude: number;
        heading?: number | null;
        accuracy?: number | null;
    };
    timestamp?: number;
    /** Android 4.3+ / iOS 15+: true cuando el sistema marca la lectura como simulada. */
    mocked?: boolean;
};

/** No confiar en coordenadas que el sistema operativo identifica como simuladas. */
export const isMockLocation = (position: unknown) =>
    Boolean(
        position
        && typeof position === 'object'
        && (position as { mocked?: unknown }).mocked === true,
    );

const isFiniteCoordinate = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

const optionalFiniteNumber = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const normalizeTimestamp = (timestamp: unknown) => {
    const parsed = optionalFiniteNumber(timestamp);
    return parsed && parsed > 0 ? parsed : Date.now();
};

const normalizeHeading = (heading: unknown): number | null => {
    const parsed = optionalFiniteNumber(heading);
    return parsed == null || parsed < 0 ? null : parsed;
};

const normalizeAccuracy = (accuracy: unknown): number | null => {
    const parsed = optionalFiniteNumber(accuracy);
    return parsed == null || parsed < 0 ? null : parsed;
};

const isValidLocation = (location: Partial<DriverLocation> | null | undefined): location is DriverLocation =>
    Boolean(
        location
        && isFiniteCoordinate(location.latitude, -90, 90)
        && isFiniteCoordinate(location.longitude, -180, 180),
    );

/** True sólo para precisiones válidas que no superan el umbral permitido. */
export const isGpsAccuracyAcceptable = (accuracy: number | null | undefined) =>
    accuracy == null || (Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= GPS_ACCURACY_THRESHOLD_M);

/**
 * Indica si una lectura GPS todavía puede usarse para cálculos de ruta.
 * Las ubicaciones cacheadas no tienen garantía de frescura y siempre deben
 * mantenerse fuera de esos cálculos.
 */
export const isLiveLocationFresh = (
    location: Pick<DriverLocation, 'timestamp'> | null | undefined,
    now = Date.now(),
) => {
    const timestamp = location?.timestamp;
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return false;

    const ageMs = now - timestamp;
    return ageMs >= -60_000 && ageMs <= APP_CONFIG.LOCATION.LIVE_LOCATION_MAX_AGE_MS;
};

const getHeadingDeltaDegrees = (first: number | null | undefined, second: number | null | undefined) => {
    const firstHeading = first ?? 0;
    const secondHeading = second ?? 0;
    const rawDelta = Math.abs(firstHeading - secondHeading) % 360;
    return rawDelta > 180 ? 360 - rawDelta : rawDelta;
};

/**
 * Decide si una nueva posición debe sincronizarse con el backend. La distancia
 * se calcula en kilómetros por Haversine y se convierte aquí a metros antes de
 * compararla con MIN_DELTA_METERS.
 */
export const shouldSyncDriverLocation = (
    previous: DriverLocation,
    next: DriverLocation,
    minDeltaMeters = APP_CONFIG.LOCATION.MIN_DELTA_METERS,
    minHeadingDeltaDegrees = APP_CONFIG.LOCATION.HEADING_MIN_DELTA_DEGREES,
) => {
    const deltaMeters = haversineDistanceKm(
        previous.latitude,
        previous.longitude,
        next.latitude,
        next.longitude,
    ) * 1000;
    const headingDelta = getHeadingDeltaDegrees(next.heading, previous.heading);

    return deltaMeters >= minDeltaMeters || headingDelta >= minHeadingDeltaDegrees;
};

const toLiveDriverLocation = (position: GeolocationSnapshot): LiveDriverLocation | null => {
    const { latitude, longitude, heading, accuracy } = position.coords;
    if (!isFiniteCoordinate(latitude, -90, 90) || !isFiniteCoordinate(longitude, -180, 180)) {
        return null;
    }

    return {
        latitude,
        longitude,
        heading: normalizeHeading(heading),
        accuracy: normalizeAccuracy(accuracy),
        timestamp: normalizeTimestamp(position.timestamp),
    };
};

/** Persiste la última ubicación válida localmente para centrar el mapa al siguiente arranque. */
const saveLastLocation = (loc: LiveDriverLocation) => {
    const cachedLocation: CachedDriverLocation = {
        latitude: loc.latitude,
        longitude: loc.longitude,
        heading: loc.heading ?? null,
        accuracy: loc.accuracy,
        timestamp: loc.timestamp,
        cachedAt: Date.now(),
    };

    AsyncStorage.setItem(LAST_LOCATION_KEY, JSON.stringify(cachedLocation)).catch(() => undefined);
};

/** Lee y valida la última ubicación cacheada. Devuelve null si no existe o está corrupta. */
const loadLastLocation = async (): Promise<CachedDriverLocation | null> => {
    try {
        const raw = await AsyncStorage.getItem(LAST_LOCATION_KEY);
        if (!raw) return null;

        const parsed: unknown = JSON.parse(raw);
        if (!isValidLocation(parsed as DriverLocation)) return null;

        const location = parsed as DriverLocation & { cachedAt?: unknown };
        return {
            latitude: location.latitude,
            longitude: location.longitude,
            heading: normalizeHeading(location.heading),
            accuracy: normalizeAccuracy(location.accuracy),
            timestamp: optionalFiniteNumber(location.timestamp),
            cachedAt: optionalFiniteNumber(location.cachedAt),
        };
    } catch {
        return null;
    }
};

/** Solicita permiso y retorna { granted, denied }. */
const requestLocationPermission = async (): Promise<{ granted: boolean; denied: boolean }> => {
    if (Platform.OS === 'android') {
        const results = await PermissionsAndroid.requestMultiple(
            [
                PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
                PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
            ],
        );
        const fineResult = results[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
        const granted = fineResult === PermissionsAndroid.RESULTS.GRANTED;
        const denied = fineResult === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN;
        return { granted, denied };
    }
    // iOS: el mapa de react-native-maps solicita permiso nativamente.
    return { granted: true, denied: false };
};

/** Abre Ajustes del dispositivo para que el conductor habilite el GPS manualmente. */
export function openLocationSettings(): void {
    Linking.openSettings();
}

export function useDriverLocation(
    _car: Car | null,
    _setCar: (car: Car | null) => void,
    mapRef: RefObject<MapView | null>,
    _driverId?: string,
    keepLiveLocationFresh = false,
) {
    // `currentLocation` se conserva como alias compatible de la lectura GPS viva.
    // Nunca se llena desde AsyncStorage: la caché sólo centra el mapa.
    const [liveLocation, setLiveLocation] = useState<LiveDriverLocation | null>(null);
    const [cachedLocation, setCachedLocation] = useState<CachedDriverLocation | null>(null);
    const [hasFreshLocation, setHasFreshLocation] = useState(false);
    const [mockLocationDetected, setMockLocationDetected] = useState(false);
    const [hasLocationPermission, setHasLocationPermission] = useState(Platform.OS !== 'android');
    // True cuando el conductor denegó el permiso con "No preguntar más".
    const [locationPermissionDenied, setLocationPermissionDenied] = useState(false);

    const hasCenteredOnGpsRef = useRef(false);
    const lastAcceptedTimestampRef = useRef(0);
    const currentLocationRequestRef = useRef<Promise<LiveDriverLocation | null> | null>(null);
    const freshnessTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const scheduleFreshnessExpiry = useCallback((location: LiveDriverLocation) => {
        if (freshnessTimeoutRef.current) {
            clearTimeout(freshnessTimeoutRef.current);
            freshnessTimeoutRef.current = null;
        }

        const fresh = isLiveLocationFresh(location);
        setHasFreshLocation(fresh);
        if (!fresh) return;

        const elapsedMs = Math.max(0, Date.now() - location.timestamp);
        const delayMs = Math.max(0, APP_CONFIG.LOCATION.LIVE_LOCATION_MAX_AGE_MS - elapsedMs) + 1;
        freshnessTimeoutRef.current = setTimeout(() => {
            setHasFreshLocation(false);
            freshnessTimeoutRef.current = null;
        }, delayMs);
    }, []);

    useEffect(() => () => {
        if (freshnessTimeoutRef.current) {
            clearTimeout(freshnessTimeoutRef.current);
        }
    }, []);

    const applyLiveLocation = useCallback((loc: LiveDriverLocation) => {
        if (loc.timestamp < lastAcceptedTimestampRef.current) return null;
        lastAcceptedTimestampRef.current = loc.timestamp;
        setMockLocationDetected(false);
        setLiveLocation(loc);
        scheduleFreshnessExpiry(loc);
        saveLastLocation(loc);
        return loc;
    }, [scheduleFreshnessExpiry]);

    const rejectMockLocation = useCallback(() => {
        if (freshnessTimeoutRef.current) {
            clearTimeout(freshnessTimeoutRef.current);
            freshnessTimeoutRef.current = null;
        }
        setMockLocationDetected(true);
        setLiveLocation(null);
        setHasFreshLocation(false);
    }, []);

    const refreshCurrentLocation = useCallback((): Promise<LiveDriverLocation | null> => {
        if (!hasLocationPermission) {
            return Promise.resolve(null);
        }
        if (currentLocationRequestRef.current) {
            return currentLocationRequestRef.current;
        }

        const request = new Promise<LiveDriverLocation | null>((resolve) => {
            let settled = false;
            let timeoutId: ReturnType<typeof setTimeout> | null = null;
            const finish = (location: LiveDriverLocation | null) => {
                if (settled) return;
                settled = true;
                if (timeoutId) clearTimeout(timeoutId);
                resolve(location);
            };
            timeoutId = setTimeout(() => finish(null), 12_000);

            Geolocation.getCurrentPosition(
                (position) => {
                    if (settled) return;
                    if (isMockLocation(position)) {
                        rejectMockLocation();
                        finish(null);
                        return;
                    }
                    const location = toLiveDriverLocation(position);
                    if (
                        !location
                        || !isGpsAccuracyAcceptable(location.accuracy)
                        || !isLiveLocationFresh(location)
                    ) {
                        finish(null);
                        return;
                    }
                    finish(applyLiveLocation(location));
                },
                () => finish(null),
                {
                    enableHighAccuracy: true,
                    timeout: 12000,
                    maximumAge: 10000,
                    distanceFilter: 0,
                },
            );
        });
        const trackedRequest = request.finally(() => {
            if (currentLocationRequestRef.current === trackedRequest) {
                currentLocationRequestRef.current = null;
            }
        });
        currentLocationRequestRef.current = trackedRequest;
        return trackedRequest;
    }, [applyLiveLocation, hasLocationPermission, rejectMockLocation]);

    // Al montar: cargar la caché sólo para que el mapa no parta de DEFAULT_REGION.
    // No se usa para rutas, matching ni decisiones relacionadas con un viaje.
    useEffect(() => {
        loadLastLocation().then((cached) => {
            if (cached && !hasCenteredOnGpsRef.current) {
                setCachedLocation(cached);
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
    }, [mapRef]);

    const [showLocationDisclosure, setShowLocationDisclosure] = useState(false);

    useEffect(() => {
        const checkExistingPermission = async () => {
            if (Platform.OS === 'android') {
                const hasFine = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
                if (hasFine) {
                    setHasLocationPermission(true);
                } else {
                    // Si no está concedido, mostramos la divulgación prominente (exigido por Google Play).
                    setShowLocationDisclosure(true);
                }
            } else {
                // iOS: el mapa solicita permiso nativamente.
                setHasLocationPermission(true);
            }
        };

        const timer = setTimeout(() => {
            checkExistingPermission().catch(() => undefined);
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
        } catch {
            // La UI ya muestra el estado de permiso; no hay nada más que recuperar aquí.
        }
    };

    const handleDeclineLocationDisclosure = () => {
        setShowLocationDisclosure(false);
        setLocationPermissionDenied(true);
    };

    useEffect(() => {
        if (!hasLocationPermission) return;

        Geolocation.setRNConfiguration({
            skipPermissionRequests: false,
            authorizationLevel: 'always',
            locationProvider: 'playServices',
        });

        const watchId = Geolocation.watchPosition(
            (position) => {
                if (isMockLocation(position)) {
                    rejectMockLocation();
                    return;
                }
                const nextLocation = toLiveDriverLocation(position);
                if (!nextLocation || !isGpsAccuracyAcceptable(nextLocation.accuracy)) {
                    return;
                }

                const acceptedLocation = applyLiveLocation(nextLocation);
                if (!acceptedLocation) return;

                if (!hasCenteredOnGpsRef.current) {
                    hasCenteredOnGpsRef.current = true;
                    mapRef.current?.animateToRegion(
                        {
                            latitude: acceptedLocation.latitude,
                            longitude: acceptedLocation.longitude,
                            latitudeDelta: 0.03,
                            longitudeDelta: 0.03,
                        },
                        0,
                    );
                }

                // Network reporting is orchestrated by useDriverLocationReporter.
                    // Mantener la última lectura local; el siguiente ciclo reintentará el reporte.
            },
            () => {
                // La ubicación previa deja de ser fresca por el temporizador y la UI puede reflejarlo.
            },
            {
                enableHighAccuracy: true,
                distanceFilter: 0,
                interval: 5000,
                fastestInterval: 2000,
            },
        );

        return () => {
            Geolocation.clearWatch(watchId);
        };
    }, [applyLiveLocation, hasLocationPermission, mapRef, rejectMockLocation]);

    // Android's distance filter can suppress callbacks while the vehicle is
    // stationary. During an active shift, request a current snapshot before
    // the last accepted fix reaches the operational freshness limit.
    useEffect(() => {
        if (!keepLiveLocationFresh || !hasLocationPermission) return;

        let refreshInFlight = false;
        let disposed = false;
        const refresh = async () => {
            if (refreshInFlight || disposed) return;
            refreshInFlight = true;
            try {
                await refreshCurrentLocation();
            } finally {
                refreshInFlight = false;
            }
        };

        void refresh();
        const intervalId = setInterval(
            () => void refresh(),
            APP_CONFIG.LOCATION.LIVE_LOCATION_REFRESH_INTERVAL_MS,
        );
        return () => {
            disposed = true;
            clearInterval(intervalId);
        };
    }, [hasLocationPermission, keepLiveLocationFresh, refreshCurrentLocation]);

    return {
        // Alias compatible: desde ahora sólo contiene GPS vivo, nunca cacheado.
        currentLocation: liveLocation,
        liveLocation,
        cachedLocation,
        hasFreshLocation,
        mockLocationDetected,
        hasLocationPermission,
        locationPermissionDenied,
        showLocationDisclosure,
        handleAcceptLocationDisclosure,
        handleDeclineLocationDisclosure,
        refreshCurrentLocation,
    };
}
