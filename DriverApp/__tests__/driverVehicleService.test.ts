import { ensureDriverCar } from '../src/services/driverVehicleService';

const baseCar = {
  id: 'driver-1',
  userId: 'driver-1',
  type: 'Go Deluxe',
  isActive: false,
};

describe('ensureDriverCar', () => {
  it('returns the existing vehicle without creating another one', async () => {
    const listCars = jest.fn().mockResolvedValue([baseCar]);
    const createCar = jest.fn();

    await expect(ensureDriverCar(
      { userId: 'driver-1', vehicleTier: 'Go Deluxe' },
      { listCars, createCar },
    )).resolves.toEqual(baseCar);

    expect(createCar).not.toHaveBeenCalled();
  });

  it('creates one inactive vehicle for an approved driver without one', async () => {
    const listCars = jest.fn().mockResolvedValue([]);
    const createCar = jest.fn().mockResolvedValue(baseCar);

    await expect(ensureDriverCar(
      {
        userId: 'driver-1',
        vehicleTier: 'Go Deluxe',
        location: { latitude: 21.5, longitude: -104.9 },
      },
      { listCars, createCar },
    )).resolves.toEqual(baseCar);

    expect(createCar).toHaveBeenCalledWith({
      userId: 'driver-1',
      type: 'Go Deluxe',
      isActive: false,
      latitude: 21.5,
      longitude: -104.9,
    });
  });

  it('recovers the existing vehicle when another approval creates it concurrently', async () => {
    const listCars = jest.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([baseCar]);
    const createCar = jest.fn().mockRejectedValue(new Error('ConditionalCheckFailedException'));

    await expect(ensureDriverCar(
      { userId: 'driver-1', vehicleTier: 'Go Deluxe' },
      { listCars, createCar },
    )).resolves.toEqual(baseCar);

    expect(createCar).toHaveBeenCalledTimes(1);
    expect(listCars).toHaveBeenCalledTimes(2);
  });
});
