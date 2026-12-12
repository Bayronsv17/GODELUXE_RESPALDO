/**
 * useUserLocation — Hook de dominio para la ubicación del usuario.
 *
 * architecture.md: Hooks separados de UI. Servicios aislados.
 *   Acceso nativo delegado a locationService. Estado global en useLocationStore.
 *
 * performance.md: Si la ubicación ya está en el store (navegación de regreso),
 *   isLocating arranca en false — cero parpadeo ni spinner innecesario.
 */
import { useState, useEffect, useCallback } from 'react';
import { Alert } from 'react-native';
import {
  fetchUserCoordinates,
  subscribeToUserCoordinates,
} from '../services/locationService';
import { useLocationStore } from '../store/useLocationStore';

const DEFAULT_DELTAS = { latitudeDelta: 0.012, longitudeDelta: 0.012 };

/**
 * @typedef {{ latitude: number, longitude: number, latitudeDelta: number, longitudeDelta: number }} Region
 *
 * @returns {{
 *   userLocation: Region | null,
 *   isLocating: boolean,
 *   error: string | null,
 *   refetch: () => void,
 * }}
 */
export const useUserLocation = () => {
  const storedLocation  = useLocationStore((s) => s.userLocation);
  const setStoreLocation = useLocationStore((s) => s.setUserLocation);

  // Si ya hay ubicación en el store (ej. volvemos del DestinationSearch),
  // arrancamos con isLocating=false y la ubicación ya disponible — sin spinner.
  const [isLocating, setIsLocating] = useState(!storedLocation);
  const [error, setError]           = useState(null);

  const fetchLocation = useCallback(async () => {
    setIsLocating(true);
    setError(null);

    const { granted, coords, error: serviceError } = await fetchUserCoordinates();

    if (!granted || serviceError) {
      const raw = serviceError ?? 'No se pudo obtener la ubicación';
      let msg = raw;
      // Mapear errores conocidos a mensajes más amigables en español
      if (/Unable to fetch location|timeout|timed out|timedout/i.test(raw)) {
        msg = 'No fue posible obtener la ubicación (tiempo de espera). Revisa permisos o la localización del simulador.';
      } else if (/denied/i.test(raw)) {
        msg = 'Permiso de ubicación denegado. Habilítalo en Ajustes.';
      }

      setError(msg);
      setIsLocating(false);
      Alert.alert('Ubicación', msg);
      return;
    }

    const region = {
      latitude:  coords.latitude,
      longitude: coords.longitude,
      ...DEFAULT_DELTAS,
    };

    // Persiste en el store global — sobrevive al desmontaje del componente
    setStoreLocation(region);
    setIsLocating(false);
  }, [setStoreLocation]);

  useEffect(() => {
    // Si ya tenemos ubicación en el store, no relanzamos el GPS
    if (storedLocation) return;
    fetchLocation();
  }, [fetchLocation, storedLocation]);

  useEffect(() => {
    let unsubscribe = () => {};
    let mounted = true;

    const startSubscription = async () => {
      unsubscribe = await subscribeToUserCoordinates({
        onCoordinates: (coords) => {
          if (!mounted) return;

          setStoreLocation({
            latitude: coords.latitude,
            longitude: coords.longitude,
            latitudeDelta: storedLocation?.latitudeDelta ?? DEFAULT_DELTAS.latitudeDelta,
            longitudeDelta: storedLocation?.longitudeDelta ?? DEFAULT_DELTAS.longitudeDelta,
          });

          setIsLocating(false);
        },
      });
    };

    startSubscription();

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [setStoreLocation, storedLocation?.latitudeDelta, storedLocation?.longitudeDelta]);

  return { userLocation: storedLocation, isLocating, error, refetch: fetchLocation };
};
