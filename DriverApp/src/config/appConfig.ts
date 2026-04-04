export const APP_CONFIG = {
    LOCATION: {
        DEFAULT_REGION: {
            latitude: 37.7749,
            longitude: -122.4194,
            latitudeDelta: 0.04,
            longitudeDelta: 0.04,
        },
        THROTTLE_MS: 8000,
        MIN_DELTA_METERS: 0.03,
        HEADING_MIN_DELTA_DEGREES: 15,
        NEAR_THRESHOLD_KM: 0.2,
        AVG_DRIVE_KMH: 35, // coarse ETA estimate for popup
    },
    DEVELOPMENT: {
        USE_STATIC_DRIVER_FALLBACK: false,
        STATIC_DRIVER_LOCATION: {
            latitude: 37.5407,
            longitude: -122.5184,
            heading: 20,
        },
    },
    ORDERS: {
        ALLOW_MANUAL_COMPLETE_WHEN_STARTED: true,
        // Keep disabled in production; enables fake trips only for local demos.
        ALLOW_SIMULATED_ORDERS: false,
    },
};
