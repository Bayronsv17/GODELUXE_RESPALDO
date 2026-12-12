import { useCallback, useRef, useState } from 'react';
import {
  reportDriverLocation,
  type DriverLocationUpdateResult,
} from '../services/driverLocationService';

export interface DriverCoordinate {
  latitude: number;
  longitude: number;
}

export interface ReportLocationOptions {
  force?: boolean;
}

export interface UseDriverLocationReporterParams {
  driverId: string | null;
  enabled?: boolean;
  minIntervalMs?: number;
}

export interface UseDriverLocationReporterResult {
  reportLocation: (
    coordinate: DriverCoordinate,
    options?: ReportLocationOptions,
  ) => Promise<DriverLocationUpdateResult | null>;
  isReporting: boolean;
  lastError: string | null;
  lastReportedAt: number | null;
}

const DEFAULT_MIN_INTERVAL_MS = 4_000;

export const useDriverLocationReporter = ({
  driverId,
  enabled = true,
  minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
}: UseDriverLocationReporterParams): UseDriverLocationReporterResult => {
  const [isReporting, setIsReporting] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastReportedAt, setLastReportedAt] = useState<number | null>(null);

  const lastSentAtRef = useRef<number | null>(null);

  const reportLocation = useCallback(
    async (
      coordinate: DriverCoordinate,
      options: ReportLocationOptions = {},
    ): Promise<DriverLocationUpdateResult | null> => {
      if (!enabled || !driverId) {
        return null;
      }

      const now = Date.now();
      const shouldThrottle =
        !options.force &&
        lastSentAtRef.current !== null &&
        now - lastSentAtRef.current < minIntervalMs;

      if (shouldThrottle) {
        return null;
      }

      setIsReporting(true);
      setLastError(null);

      try {
        const result = await reportDriverLocation({
          driverId,
          lat: coordinate.latitude,
          lng: coordinate.longitude,
        });

        lastSentAtRef.current = now;
        setLastReportedAt(now);
        return result;
      } catch (error: unknown) {
        const message =
          error instanceof Error
            ? error.message
            : 'No se pudo actualizar la ubicación del conductor';

        setLastError(message);
        throw error instanceof Error ? error : new Error(message);
      } finally {
        setIsReporting(false);
      }
    },
    [driverId, enabled, minIntervalMs],
  );

  return {
    reportLocation,
    isReporting,
    lastError,
    lastReportedAt,
  };
};

export default useDriverLocationReporter;