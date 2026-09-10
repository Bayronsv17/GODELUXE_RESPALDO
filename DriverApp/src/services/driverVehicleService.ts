import { normalizeServiceType } from '../constants/driverConstants';
import { Car } from '../types';
import { listUserCars } from './amplifyDataService';
import { provisionDriverCar } from './driverApiService';

type DriverVehicleLocation = {
  latitude?: number;
  longitude?: number;
};

export type EnsureDriverCarInput = {
  userId: string;
  vehicleTier?: string | null;
  location?: DriverVehicleLocation | null;
};

type DriverVehicleDependencies = {
  listCars: (userId: string) => Promise<Car[]>;
  provisionCar: (input: Partial<Car> & { userId: string; type: string; isActive: boolean }) => Promise<Car>;
};

const defaultDependencies: DriverVehicleDependencies = {
  listCars: listUserCars,
  provisionCar: async input => (await provisionDriverCar({
    vehicleTier: input.type,
    latitude: input.latitude ?? undefined,
    longitude: input.longitude ?? undefined,
    idempotencyKey: `car-provision:${input.userId}`,
  })).car,
};

/**
 * Returns the single vehicle assigned to a driver, creating it only when none
 * exists. The authenticated driver backend uses the Cognito sub as the
 * record id, and a second lookup after a failed provision resolves concurrent
 * approval events.
 */
export const ensureDriverCar = async (
  { userId, vehicleTier, location }: EnsureDriverCarInput,
  dependencies: DriverVehicleDependencies = defaultDependencies,
): Promise<Car> => {
  if (!userId) throw new Error('DRIVER_ID_REQUIRED');

  const existingCars = await dependencies.listCars(userId);
  if (existingCars.length > 1) throw new Error('DUPLICATE_DRIVER_CARS');
  if (existingCars[0]) return existingCars[0];

  try {
    return await dependencies.provisionCar({
      userId,
      type: normalizeServiceType(vehicleTier) ?? 'Go Taxi',
      isActive: false,
      latitude: location?.latitude ?? 0,
      longitude: location?.longitude ?? 0,
    });
  } catch (createError) {
    // A simultaneous session/approval may have created the same sub already.
    // Re-read before surfacing the original error so the operation is idempotent.
    const recoveredCars = await dependencies.listCars(userId).catch(() => []);
    if (recoveredCars.length > 1) throw new Error('DUPLICATE_DRIVER_CARS');
    if (recoveredCars[0]) return recoveredCars[0];
    throw createError;
  }
};
