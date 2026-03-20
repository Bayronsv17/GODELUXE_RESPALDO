/**
 * locationService — Abstracción del módulo nativo de geolocalización.
 *
 * architecture.md: Servicios aislados — ningún hook ni componente llama
 *   a Geolocation directamente. Todo el acceso nativo pasa por aquí.
 *
 * Beneficios:
 *  - Testeable: se mockea este módulo en tests, no el nativo.
 *  - Intercambiable: si se migra a expo-location o similar, solo cambia este archivo.
 *  - Sin lógica de React — puro JS, sin hooks ni estado.
 */
import { Platform, PermissionsAndroid } from 'react-native';
import Geolocation from '@react-native-community/geolocation';

/**
 * @typedef {{ latitude: number, longitude: number }} Coordinates
 * @typedef {{ coords: Coordinates }} GeoPosition
 * @typedef {{ code: number, message: string }} GeoError
 */

// ─── Permisos ────────────────────────────────────────────────────────────────

/**
 * Solicita permiso ACCESS_FINE_LOCATION en Android.
 * En iOS los permisos se declaran en Info.plist; este método retorna true directamente.
 *
 * @returns {Promise<boolean>}
 */
const requestLocationPermission = async () => {
  if (Platform.OS !== 'android') return true;

  try {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      {
        title: 'Permiso de Ubicación',
        message:
          'goDeluxe necesita acceder a tu ubicación para mostrarte conductores cercanos.',
        buttonNeutral: 'Preguntarme después',
        buttonNegative: 'Cancelar',
        buttonPositive: 'Aceptar',
      },
    );
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
};

// ─── Posición ─────────────────────────────────────────────────────────────────

/**
 * Obtiene la posición actual del dispositivo.
 * Resuelve con { latitude, longitude } o rechaza con el GeoError nativo.
 *
 * @returns {Promise<Coordinates>}
 */
const getCurrentPosition = () =>
  new Promise((resolve, reject) => {
    Geolocation.getCurrentPosition(
      (position) => resolve(position.coords),
      (error) => reject(error),
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 10000,
      },
    );
  });

// ─── API pública ──────────────────────────────────────────────────────────────

/**
 * Solicita permiso y resuelve la posición en una sola llamada.
 *
 * @returns {Promise<{ granted: boolean, coords: Coordinates | null, error: string | null }>}
 */
/**
 * Convierte coordenadas en un nombre de lugar legible usando Google Geocoding API.
 *
 * @param {number} latitude
 * @param {number} longitude
 * @returns {Promise<{ displayName: string, formattedAddress: string } | null>}
 */
export const reverseGeocode = async (latitude, longitude) => {
  try {
    const { GOOGLE_MAPS_API_KEY } = require('../config/env');
    if (!GOOGLE_MAPS_API_KEY) {
      console.warn('GOOGLE_MAPS_API_KEY no está configurada');
      return null;
    }
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${latitude},${longitude}&key=${GOOGLE_MAPS_API_KEY}&language=es`;
    const response = await fetch(url);
    const json = await response.json();
    if (json.status !== 'OK') {
      console.warn('Geocoding status:', json.status, json.error_message);
      return null;
    }
    if (!json.results?.length) return null;

    const result = json.results[0];
    const formattedAddress = result.formatted_address ?? '';

    // Buscar un nombre corto: calle o barrio en los componentes de dirección
    const preferred = ['route', 'sublocality_level_1', 'locality', 'establishment'];
    let displayName = null;
    for (const pref of preferred) {
      const comp = result.address_components?.find((c) => c.types?.includes(pref));
      if (comp) { displayName = comp.long_name; break; }
    }
    // Fallback: primer segmento antes de la coma del formatted_address
    if (!displayName) displayName = formattedAddress.split(',')[0].trim();

    console.log('✓ Reverse geocoding:', { latitude, longitude, displayName, formattedAddress });
    return { displayName: displayName || 'Coordenadas marcadas', formattedAddress };
  } catch (err) {
    console.error('reverseGeocode error:', err.message);
    return null;
  }
};

export const fetchUserCoordinates = async () => {
  const granted = await requestLocationPermission();

  if (!granted) {
    return { granted: false, coords: null, error: 'Permiso de ubicación denegado' };
  }

  try {
    const coords = await getCurrentPosition();
    return { granted: true, coords, error: null };
  } catch (err) {
    return {
      granted: true,
      coords: null,
      error: err?.message ?? 'No se pudo obtener la ubicación',
    };
  }
};
