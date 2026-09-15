export const MAX_PICKUP_RADIUS_KM = 10;
export const validCoordinates = (lat: unknown, lng: unknown) =>
  typeof lat === 'number' && Number.isFinite(lat) && Math.abs(lat) <= 90
  && typeof lng === 'number' && Number.isFinite(lng) && Math.abs(lng) <= 180;
export function withinPickupRadius(lat: unknown, lng: unknown, pickupLat: unknown, pickupLng: unknown) {
  if (!validCoordinates(lat, lng) || !validCoordinates(pickupLat, pickupLng)) return false;
  const rad = (value: number) => value * Math.PI / 180;
  const a = Math.sin(rad((pickupLat as number) - (lat as number)) / 2) ** 2
    + Math.cos(rad(lat as number)) * Math.cos(rad(pickupLat as number)) * Math.sin(rad((pickupLng as number) - (lng as number)) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a))) <= MAX_PICKUP_RADIUS_KM;
}
