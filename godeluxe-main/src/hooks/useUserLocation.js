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
import { fetchUserCoordinates } from '../services/locationService';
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
      const msg = serviceError ?? 'No se pudo obtener la ubicación';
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

  return { userLocation: storedLocation, isLocating, error, refetch: fetchLocation };
};
