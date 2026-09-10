import { config } from './env';

export const APP_CONFIG = {
  /**
   * REST API for the Driver App.
   * DRIVER_BASE_URL is the sole command backend boundary.
   */
  REST_API: {
    DRIVER_BASE_URL: config.DRIVER_API_URL,
    GEO_BASE_URL: config.REST_GEO_BASE_URL,
    STRIPE_PUBLISHABLE_KEY: config.STRIPE_PUBLISHABLE_KEY,

    TIMEOUT_MS: 10000,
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
    MIN_DELTA_METERS: 30,
    LIVE_LOCATION_MAX_AGE_MS: 20_000,
    LIVE_LOCATION_REFRESH_INTERVAL_MS: 10_000,
    HEADING_MIN_DELTA_DEGREES: 15,
    NEAR_THRESHOLD_KM: 0.2,
    AVG_DRIVE_KMH: 35,
  },
  ORDERS: {
    ALLOW_MANUAL_COMPLETE_WHEN_STARTED: true,
  },
};
