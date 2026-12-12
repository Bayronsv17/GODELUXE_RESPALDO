import AsyncStorage from '@react-native-async-storage/async-storage';

const TRIP_LINKS_STORAGE_KEY = 'godeluxe.trip-links.v1';

type TripLinkMap = Record<string, string>;

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

const parseTripLinkMap = (value: string | null): TripLinkMap => {
  if (!value) return {};

  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed)) return {};

    return Object.entries(parsed).reduce<TripLinkMap>((acc, [orderId, tripId]) => {
      if (typeof orderId === 'string' && typeof tripId === 'string' && tripId.trim()) {
        acc[orderId] = tripId;
      }

      return acc;
    }, {});
  } catch {
    return {};
  }
};

const readTripLinks = async (): Promise<TripLinkMap> => {
  const rawValue = await AsyncStorage.getItem(TRIP_LINKS_STORAGE_KEY);
  return parseTripLinkMap(rawValue);
};

export const linkOrderToTrip = async (orderId: string, tripId: string): Promise<void> => {
  const normalizedOrderId = orderId.trim();
  const normalizedTripId = tripId.trim();

  if (!normalizedOrderId || !normalizedTripId) return;

  const currentLinks = await readTripLinks();
  currentLinks[normalizedOrderId] = normalizedTripId;

  await AsyncStorage.setItem(TRIP_LINKS_STORAGE_KEY, JSON.stringify(currentLinks));
};

export const getTripIdsForOrders = async (orderIds: string[]): Promise<TripLinkMap> => {
  if (!orderIds.length) return {};

  const currentLinks = await readTripLinks();

  return orderIds.reduce<TripLinkMap>((acc, orderId) => {
    const tripId = currentLinks[orderId];
    if (typeof tripId === 'string' && tripId.trim()) {
      acc[orderId] = tripId;
    }
    return acc;
  }, {});
};