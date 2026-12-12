/**
 * Archivo de configuración centralizado.
 *
 * Variables inyectadas en tiempo de compilación por react-native-dotenv (babel plugin).
 * NUNCA coloques valores reales aquí. Crea un archivo .env local (gitignored).
 * Copia .env.example → .env y completa los valores.
 */


import {
  GOOGLE_MAPS_API_KEY as _GOOGLE_MAPS_API_KEY,
  DRIVER_LOCATION_UPDATE_ENDPOINT as _DRIVER_LOCATION_UPDATE_ENDPOINT,
  NEARBY_DRIVERS_API_URL as _NEARBY_DRIVERS_API_URL,
  TRIPS_API_URL as _TRIPS_API_URL,
  PASSENGER_TRIPS_API_URL as _PASSENGER_TRIPS_API_URL,
  STRIPE_PUBLISHABLE_KEY as _STRIPE_PUBLISHABLE_KEY,
  CHAT_CRYPTO_SALT as _CHAT_CRYPTO_SALT,
} from '@env';

if (!_GOOGLE_MAPS_API_KEY) {
  throw new Error(
    '[Config] GOOGLE_MAPS_API_KEY is not defined. ' +
      'Copy .env.example to .env and set the variable before running the app.',
  );
}

if (!_STRIPE_PUBLISHABLE_KEY) {
  throw new Error(
    '[Config] STRIPE_PUBLISHABLE_KEY is not defined. ' +
      'Copy .env.example to .env and set the variable before running the app.',
  );
}

if (!/^pk_(test|live)_[A-Za-z0-9]+$/.test(_STRIPE_PUBLISHABLE_KEY)) {
  throw new Error(
    '[Config] STRIPE_PUBLISHABLE_KEY has an invalid format. ' +
      'Expected pk_test_... or pk_live_...',
  );
}

export const config = {
  GOOGLE_MAPS_API_KEY: _GOOGLE_MAPS_API_KEY,
  DRIVER_LOCATION_UPDATE_ENDPOINT: _DRIVER_LOCATION_UPDATE_ENDPOINT,
  NEARBY_DRIVERS_API_URL: _NEARBY_DRIVERS_API_URL,
  TRIPS_API_URL: _TRIPS_API_URL,
  PASSENGER_TRIPS_API_URL: _PASSENGER_TRIPS_API_URL,
  STRIPE_PUBLISHABLE_KEY: _STRIPE_PUBLISHABLE_KEY,
  CHAT_CRYPTO_SALT: _CHAT_CRYPTO_SALT,
};

export const {
  GOOGLE_MAPS_API_KEY,
  DRIVER_LOCATION_UPDATE_ENDPOINT,
  NEARBY_DRIVERS_API_URL,
  TRIPS_API_URL,
  PASSENGER_TRIPS_API_URL,
  CHAT_CRYPTO_SALT,
} = config;

export default config;
