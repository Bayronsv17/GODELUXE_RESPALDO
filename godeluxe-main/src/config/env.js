/**
 * Archivo de configuración centralizado.
 *
 * Variables inyectadas en tiempo de compilación por react-native-dotenv (babel plugin).
 * NUNCA coloques valores reales aquí. Crea un archivo .env local (gitignored).
 * Copia .env.example → .env y completa los valores.
 */


import { GOOGLE_MAPS_API_KEY as _GOOGLE_MAPS_API_KEY } from '@env';

if (!_GOOGLE_MAPS_API_KEY) {
  throw new Error(
    '[Config] GOOGLE_MAPS_API_KEY is not defined. ' +
      'Copy .env.example to .env and set the variable before running the app.',
  );
}

export const config = {
  GOOGLE_MAPS_API_KEY: _GOOGLE_MAPS_API_KEY,
};

export const { GOOGLE_MAPS_API_KEY } = config;

export default config;
