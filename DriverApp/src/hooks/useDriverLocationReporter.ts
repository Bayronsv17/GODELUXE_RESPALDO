import { useEffect, useRef } from 'react';
import type { Car } from '../types';
import { APP_CONFIG } from '../config/appConfig';
import { reportDriverPosition } from '../services/driverApiService';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import { logOrderDiagnostic } from '../utils/secureDiagnostics';
import { isLiveLocationFresh } from './useDriverLocation';

interface DriverPosition {
  latitude: number;
  longitude: number;
  heading?: number | null;
  accuracy?: number | null;
  timestamp: number;
}

export const useDriverLocationReporter = ({
  enabled,
  car,
  position,
}: {
  enabled: boolean;
  car: Car | null;
  position?: DriverPosition | null;
}) => {
  const isConnected = useOfflineQueueStore(state => state.isConnected);
  const latestRef = useRef(position);
  const inFlightRef = useRef(false);
  const reportSequenceRef = useRef(0);
  const hasPosition = position != null;
  latestRef.current = position;

  useEffect(() => {
    if (!enabled || !isConnected || !car?.id || !hasPosition) return;

    const report = async () => {
      const current = latestRef.current;
      if (!current || !isLiveLocationFresh(current) || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const result = await reportDriverPosition({
          carId: car.id,
          position: current,
          // A GPS provider can keep the same timestamp while the car is
          // stationary. Every heartbeat still needs a fresh command so Redis
          // presence does not expire and an old idempotent replay cannot
          // return a pre-claim/pre-transition Car snapshot.
          idempotencyKey: `location:${car.id}:${Date.now()}:${reportSequenceRef.current++}`,
        });
        if (result.nearbyProjection === 'DEGRADED') {
          logOrderDiagnostic('driver_nearby_sync_degraded', { carId: car.id });
        }
      } catch (error) {
        logOrderDiagnostic('driver_location_report_failed', {
          carId: car.id,
          message: error instanceof Error ? error.message : 'unknown',
        });
      } finally {
        inFlightRef.current = false;
      }
    };

    void report();
    const interval = setInterval(() => void report(), APP_CONFIG.REST_API.LOCATION_REPORT_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [car?.id, enabled, hasPosition, isConnected]);
};
