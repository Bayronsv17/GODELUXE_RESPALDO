import AsyncStorage from '@react-native-async-storage/async-storage';
import type { DriverInfo } from '../types/driver';

const ACTIVE_TRIP_SESSION_KEY = 'godeluxe.active-trip-session.v1';

interface Coords {
  latitude: number;
  longitude: number;
  displayName?: string;
  formattedAddress?: string;
}

export interface ActiveTripSession {
  orderId: string;
  driver: DriverInfo;
  origin: Coords;
  destination: Coords;
  tripPrice: number;
  paymentIntentId?: string | null;
  paymentProvider?: string | null;
  paymentMethodLabel?: string | null;
  paymentMethodId?: string | null;
  paymentAmountCents?: number | null;
  savedAt: string;
}

const isValidCoords = (value: unknown): value is Coords => {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Coords;
  return Number.isFinite(candidate.latitude) && Number.isFinite(candidate.longitude);
};

const isValidDriver = (value: unknown): value is DriverInfo => {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as DriverInfo;

  return (
    typeof candidate.id === 'string' && !!candidate.id.trim() &&
    typeof candidate.name === 'string' && !!candidate.name.trim() &&
    typeof candidate.vehicleType === 'string' && !!candidate.vehicleType.trim() &&
    typeof candidate.licensePlate === 'string' &&
    typeof candidate.carId === 'string' && !!candidate.carId.trim()
  );
};

const isValidSession = (value: unknown): value is ActiveTripSession => {
  if (!value || typeof value !== 'object') return false;
  const session = value as ActiveTripSession;

  return (
    typeof session.orderId === 'string' && !!session.orderId.trim() &&
    isValidDriver(session.driver) &&
    isValidCoords(session.origin) &&
    isValidCoords(session.destination) &&
    typeof session.tripPrice === 'number' && Number.isFinite(session.tripPrice) &&
    (session.paymentIntentId === undefined || session.paymentIntentId === null || typeof session.paymentIntentId === 'string') &&
    (session.paymentProvider === undefined || session.paymentProvider === null || typeof session.paymentProvider === 'string') &&
    (session.paymentMethodLabel === undefined || session.paymentMethodLabel === null || typeof session.paymentMethodLabel === 'string') &&
    (session.paymentMethodId === undefined || session.paymentMethodId === null || typeof session.paymentMethodId === 'string') &&
    (session.paymentAmountCents === undefined || session.paymentAmountCents === null || (Number.isInteger(session.paymentAmountCents) && session.paymentAmountCents >= 0)) &&
    typeof session.savedAt === 'string' && !!session.savedAt.trim()
  );
};

export const saveActiveTripSession = async (session: ActiveTripSession): Promise<void> => {
  try {
    await AsyncStorage.setItem(ACTIVE_TRIP_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore persistence errors to avoid blocking user flow.
  }
};

export const readActiveTripSession = async (): Promise<ActiveTripSession | null> => {
  try {
    const rawValue = await AsyncStorage.getItem(ACTIVE_TRIP_SESSION_KEY);
    if (!rawValue) return null;

    const parsed = JSON.parse(rawValue) as unknown;
    if (!isValidSession(parsed)) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
};

export const clearActiveTripSession = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem(ACTIVE_TRIP_SESSION_KEY);
  } catch {
    // Ignore cache clear errors.
  }
};
