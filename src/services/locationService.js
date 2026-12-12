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
const getCurrentPosition = (opts = {}) =>
  new Promise((resolve, reject) => {
    const defaultOpts = {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 10000,
    };
    Geolocation.getCurrentPosition(
      (position) => resolve(position.coords),
      (error) => reject(error),
      { ...defaultOpts, ...opts },
    );
  });

/**
 * Intenta obtener una primera ubicación rápida usando watchPosition.
 * Resuelve con coords al primer resultado y limpia el watcher.
 * Rechaza si no hay resultado dentro de `timeout`.
 */
const getPositionFromWatch = (opts = {}) =>
  new Promise((resolve, reject) => {
    const defaultOpts = { enableHighAccuracy: false, distanceFilter: 0 };
    let timedOut = false;
    const merged = { ...defaultOpts, ...opts };

    const watchId = Geolocation.watchPosition(
      (position) => {
        if (timedOut) return;
        try {
          Geolocation.clearWatch(watchId);
        } catch (e) {
          // ignore
        }
        resolve(position.coords);
      },
      (error) => {
        if (timedOut) return;
        try {
          Geolocation.clearWatch(watchId);
        } catch (e) {}
        reject(error);
      },
      merged,
    );

    const timeout = opts.timeout || 8000;
    const t = setTimeout(() => {
      timedOut = true;
      try {
        Geolocation.clearWatch(watchId);
      } catch (e) {}
      reject(new Error('watchPosition timeout'));
    }, timeout);

    // cleanup if resolved earlier
    const finalize = () => clearTimeout(t);
    // ensure finalize runs on both resolve/reject
    // Note: resolve/reject above already clear watch; finalize clears timer
    // no-op here since finalize is local; GC will handle.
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
    // Intento rápido: usar watchPosition para obtener cualquier ubicación cached/rápida
    try {
      console.debug('locationService: trying watchPosition quick attempt');
      const coords = await getPositionFromWatch({ timeout: 8000 });
      console.debug('locationService: watchPosition success', coords);
      return { granted: true, coords, error: null };
    } catch (watchErr) {
      console.debug('locationService: watchPosition failed', watchErr?.message || watchErr);
      // continuar con el intento normal
    }

    // Intento primario: alta precisión, timeout moderado
    try {
      console.debug('locationService: trying getCurrentPosition high-accuracy');
      const coords = await getCurrentPosition();
      console.debug('locationService: high-accuracy success', coords);
      return { granted: true, coords, error: null };
    } catch (errPrimary) {
      console.debug('locationService: high-accuracy failed', errPrimary?.message || errPrimary);
      // Si el primer intento falla por timeout, intentamos una segunda vez
      // con menor precisión y mayor timeout (más tolerante en simuladores o GPS lento).
      const isTimeout = errPrimary?.code === 3 || /timeout/i.test(errPrimary?.message || '');
      if (isTimeout) {
        try {
          console.debug('locationService: trying getCurrentPosition fallback low-accuracy');
          const coords = await getCurrentPosition({ enableHighAccuracy: false, timeout: 30000 });
          console.debug('locationService: fallback success', coords);
          return { granted: true, coords, error: null };
        } catch (errSecondary) {
          console.debug('locationService: fallback failed', errSecondary?.message || errSecondary);
          const msg = errSecondary?.message ?? errPrimary?.message ?? 'No se pudo obtener la ubicación';
          return { granted: true, coords: null, error: msg };
        }
      }
      // Si no fue timeout, rethrow para llegar al catch exterior
      throw errPrimary;
    }
  } catch (err) {
    return {
      granted: true,
      coords: null,
      error: err?.message ?? 'No se pudo obtener la ubicación',
    };
  }
};

/**
 * Se suscribe a cambios de ubicación en tiempo real.
 * Retorna una función de cleanup para detener el watcher.
 *
 * @param {{
 *  onCoordinates: (coords: Coordinates) => void,
 *  onError?: (message: string) => void,
 *  options?: object,
 * }} params
 * @returns {Promise<() => void>}
 */
export const subscribeToUserCoordinates = async ({
  onCoordinates,
  onError,
  options = {},
}) => {
  const granted = await requestLocationPermission();

  if (!granted) {
    onError?.('Permiso de ubicación denegado');
    return () => {};
  }

  const watchId = Geolocation.watchPosition(
    (position) => {
      if (!position?.coords) return;
      onCoordinates(position.coords);
    },
    (error) => {
      const msg = error?.message ?? 'No se pudo actualizar la ubicación';
      onError?.(msg);
    },
    {
      enableHighAccuracy: true,
      distanceFilter: 0,
      interval: 1500,
      fastestInterval: 1000,
      ...options,
    },
  );

  return () => {
    try {
      Geolocation.clearWatch(watchId);
    } catch {
      // no-op
    }
  };
};
