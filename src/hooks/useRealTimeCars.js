import { useEffect, useState } from 'react';
import { initializeRealTimeConnection, disconnectRealTimeConnection } from '../services/realTimeCarService';

/**
 * Hook para obtener datos de coches en tiempo real
 * @param {boolean} enabled - Si está habilitada la conexión en tiempo real
 * @param {string} serverUrl - URL del servidor WebSocket (ej: ws://localhost:8080)
 * @param {array} defaultCars - Coches por defecto si no hay conexión
 * @returns {array} Array de coches actualizado en tiempo real
 */
export const useRealTimeCars = (enabled = true, serverUrl = null, defaultCars = []) => {
  const [cars, setCars] = useState(defaultCars);

  useEffect(() => {
    if (!enabled || !serverUrl) {
      return;
    }

    // Inicializar conexión en tiempo real
    const handleCarsUpdate = (updatedCars) => {
      setCars(updatedCars);
    };

    initializeRealTimeConnection(serverUrl, handleCarsUpdate);

    // Cleanup: desconectar cuando el componente se desmonta
    return () => {
      disconnectRealTimeConnection();
    };
  }, [enabled, serverUrl]);

  return cars;
};
