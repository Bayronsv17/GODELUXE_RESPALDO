import { createDriverSOSAlert } from './driverApiService';
import type { DriverSOSAlertResult } from '../types';

interface SOSParams {
  carId: string;
  orderId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

let sosSequence = 0;

export async function sendSOSAlert({
  carId,
  orderId,
  latitude,
  longitude,
}: SOSParams): Promise<DriverSOSAlertResult> {
  const hasLocation = Number.isFinite(latitude) && Number.isFinite(longitude);
  return createDriverSOSAlert({
    carId,
    orderId,
    position: hasLocation
      ? { latitude: latitude as number, longitude: longitude as number }
      : null,
    idempotencyKey: `sos:${carId}:${Date.now()}:${sosSequence++}`,
  });
}
