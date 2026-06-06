import { STRIPE_PAYMENTS_API_URL, STRIPE_PUBLISHABLE_KEY } from '@env';

export const APP_CONFIG = {
    /**
     * REST API — nueva infraestructura GoDeluxe (API Gateway + Lambda + RDS/Redis)
     * GEO_API: maneja posición de conductores en Redis (ElastiCache)
     * MAIN_API: maneja viajes y perfiles en PostgreSQL (RDS)
     */
    REST_API: {
        /** Endpoint para reportar/actualizar posición del conductor → Redis */
        GEO_BASE_URL: 'https://fpnzev698k.execute-api.us-east-2.amazonaws.com',
        /** Endpoint principal para viajes, conductores cercanos, estimaciones → RDS */
        MAIN_BASE_URL: 'https://nzx17tqoaf.execute-api.us-east-2.amazonaws.com',
        /** Endpoint para el proxy de pagos (Stripe create/capture) */
        PAYMENTS_API_URL: STRIPE_PAYMENTS_API_URL || 'https://nzx17tqoaf.execute-api.us-east-2.amazonaws.com/payments',
        /** Clave pública de Stripe */
        STRIPE_PUBLISHABLE_KEY: STRIPE_PUBLISHABLE_KEY || 'pk_test_51TZgVfEzGjlNGMlKDkT7CaRGpUnLz66Uyv2qfI6yBpNQhrT0UEfvrY6JCh7PhJXXH2YWfRsQeLfuzdezgPy9imNb00virJLPsE',


        /** Tiempo máximo de espera por petición (ms) */
        TIMEOUT_MS: 10000,
        /** Intervalo de reporte de posición al Redis/AppSync (ms) */
        LOCATION_REPORT_INTERVAL_MS: 10000,
    },
    LOCATION: {
        DEFAULT_REGION: {
            latitude: 21.5039,
            longitude: -104.8947,
            latitudeDelta: 0.04,
            longitudeDelta: 0.04,
        },
        THROTTLE_MS: 10000,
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
    },
};
