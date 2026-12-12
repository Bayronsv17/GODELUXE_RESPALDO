import { useCallback, useRef, useState, useEffect } from 'react';
import { useRealTimeCars } from '../../hooks/useRealTimeCars';

export const useHomeMapLogic = ({
  cars,
  realTimeEnabled,
  realTimeServerUrl,
  showRoute,
  origin,
  destination,
  userRegion,
  followUser = false,
  routeBottomPadding = 300,
  onUserLocationCoordinateChange = null,
}) => {
  const mapRef = useRef(null);
  const routeCoordsRef = useRef(null); // Guarda los coords reales de la polilínea para recenter
  const [error, setError] = useState(null);
  const [selectedMarkerId, setSelectedMarkerId] = useState(null);

  // Obtener coches en tiempo real si está habilitado
  const realTimeCars = useRealTimeCars(realTimeEnabled, realTimeServerUrl, cars);
  const displayCars = realTimeEnabled ? realTimeCars : cars;

  const handleMapError = useCallback((errorMsg) => {
    if (__DEV__) console.log('Map Error:', errorMsg);
    setError(`Error Maps: ${JSON.stringify(errorMsg)}`);
  }, []);

  const handleDirectionsReady = useCallback((result) => {
    if (__DEV__) {
      console.log('Ruta calculada, distancia:', result.distance, 'km, duración:', result.duration, 'min');
    }
    // Guardar los coords reales de la polilínea para recenterRoute y focusOrigin
    if (result.coordinates?.length >= 2) {
      routeCoordsRef.current = result.coordinates;
    }
    // PREVIEW: fit toda la ruta para que el usuario vea el recorrido completo
    // Usa routeBottomPadding para que la ruta quede centrada en el área visible
    // por encima del BottomSheet (evita que quede tapada por el sheet).
    if (mapRef.current && result.coordinates?.length >= 2) {
      mapRef.current.fitToCoordinates(result.coordinates, {
        edgePadding: { top: 100, right: 50, bottom: routeBottomPadding + 30, left: 50 },
        animated: true,
      });
    }
  }, [routeBottomPadding]);

  const handleDirectionsError = useCallback((error) => {
    if (__DEV__) console.error('Error al calcular la ruta:', error);
    setError(`Error en la ruta: ${error}`);
  }, []);

  useEffect(() => {
    if (__DEV__ && showRoute && origin && destination) {
      console.log('🗺️ Mostrando ruta:', { origin, destination });
    }
  }, [showRoute, origin, destination]);

  // Animar/centrar el mapa cuando cambian origin/destination
  useEffect(() => {
    // Nueva ruta → invalida la polilínea cacheada
    routeCoordsRef.current = null;

    const attemptFit = () => {
      if (!mapRef.current) {
        console.warn('mapRef no está listo, reintentando...');
        setTimeout(attemptFit, 500);
        return;
      }

      // Si hay ruta activa → fit inicial con origin+dest como bounding box.
      // handleDirectionsReady refinará con la polilínea real en cuanto llegue la respuesta.
      if (showRoute && origin?.latitude && origin?.longitude && destination?.latitude && destination?.longitude) {
        try {
          const coords = [
            { latitude: origin.latitude, longitude: origin.longitude },
            { latitude: destination.latitude, longitude: destination.longitude },
          ];
          const fitCoords = routeCoordsRef.current ?? coords;
          if (__DEV__) console.log('✓ Preview fit con', fitCoords.length, 'puntos');
          mapRef.current.fitToCoordinates(fitCoords, {
            edgePadding: { top: 100, right: 50, bottom: routeBottomPadding + 30, left: 50 },
            animated: true,
          });
          return;
        } catch (e) {
          if (__DEV__) console.warn('fitToCoordinates failed:', e.message);
        }
      }

      // Sin ruta: si solo hay destino (buscando), centrar en destino
      if (destination?.latitude && destination?.longitude && !showRoute) {
        try {
          mapRef.current.animateToRegion(
            {
              latitude: destination.latitude,
              longitude: destination.longitude,
              latitudeDelta: 0.05,
              longitudeDelta: 0.05,
            },
            600,
          );
        } catch (e) { if (__DEV__) console.warn(e); }
        return;
      }

      // Sin ruta: si solo hay origen, centrar en origen
      if (origin?.latitude && origin?.longitude && !showRoute) {
        try {
          mapRef.current.animateToRegion(
            {
              latitude: origin.latitude,
              longitude: origin.longitude,
              latitudeDelta: 0.05,
              longitudeDelta: 0.05,
            },
            600,
          );
        } catch (e) { if (__DEV__) console.warn(e); }
      }
    };

    attemptFit();
  }, [origin, destination, showRoute, routeBottomPadding]);

  // Centra la cámara en una región dada (botón GPS)
  const locateUser = useCallback((region) => {
    if (!mapRef.current || !region) return;
    try {
      mapRef.current.animateToRegion(
        {
          latitude: region.latitude,
          longitude: region.longitude,
          latitudeDelta: region.latitudeDelta ?? 0.01,
          longitudeDelta: region.longitudeDelta ?? 0.01,
        },
        400,
      );
    } catch (e) {
      if (__DEV__) console.warn('locateUser failed:', e.message);
    }
  }, []);

  // Centra en origen (o ubicación del usuario) — llamar al iniciar viaje activo
  const focusOrigin = useCallback((userLocation = null) => {
    if (!mapRef.current) return;
    const target = userLocation ?? origin;
    if (!target?.latitude) return;
    try {
      if (__DEV__) console.log('🚀 focusOrigin → viaje activo:', target);
      mapRef.current.animateToRegion(
        {
          latitude: target.latitude,
          longitude: target.longitude,
          latitudeDelta: 0.008,
          longitudeDelta: 0.008,
        },
        500,
      );
    } catch (e) {
      if (__DEV__) console.warn('focusOrigin failed:', e.message);
    }
  }, [origin]);

  // Ajusta la vista para mostrar toda la ruta completa (botón recentrar / cancelar)
  const recenterRoute = useCallback(() => {
    if (!mapRef.current) return;
    // Prioridad: usar polilínea real guardada. Fallback: 2 puntos extremos.
    const coords = routeCoordsRef.current ?? (
      origin?.latitude && destination?.latitude
        ? [
            { latitude: origin.latitude, longitude: origin.longitude },
            { latitude: destination.latitude, longitude: destination.longitude },
          ]
        : null
    );
    if (!coords || coords.length < 2) return;
    try {
      if (__DEV__) console.log('🎯 recenterRoute con', coords.length, 'puntos');
      mapRef.current.fitToCoordinates(coords, {
        edgePadding: { top: 100, right: 50, bottom: routeBottomPadding + 30, left: 50 },
        animated: true,
      });
    } catch (e) {
      if (__DEV__) console.warn('recenterRoute failed:', e.message);
    }
  }, [origin, destination, routeBottomPadding]);

  // Solo notifica al padre sobre cambios de ubicación.
  // NO re-centra la cámara: la navegación es libre y el usuario usa los
  // botones explícitos (locateUser / focusOrigin / recenterRoute) para recentrar.
  const onUserLocationChange = useCallback(
    (event) => {
      if (!event || !event.nativeEvent) return;
      const { coordinate } = event.nativeEvent;
      if (!coordinate) return;

      if (onUserLocationCoordinateChange) {
        void Promise.resolve(onUserLocationCoordinateChange(coordinate)).catch(() => undefined);
      }
    },
    [onUserLocationCoordinateChange]
  );

  return {
    mapRef,
    error,
    setError,
    selectedMarkerId,
    setSelectedMarkerId,
    displayCars,
    handleMapError,
    handleDirectionsReady,
    handleDirectionsError,
    recenterRoute,
    focusOrigin,
    locateUser,
    onUserLocationChange,
  };
};
