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
    const provisionCar = jest.fn();

    await expect(ensureDriverCar(
      { userId: 'driver-1', vehicleTier: 'Go Deluxe' },
      { listCars, provisionCar },
    )).resolves.toEqual(baseCar);

    expect(provisionCar).not.toHaveBeenCalled();
  });

  it('creates one inactive vehicle for an approved driver without one', async () => {
    const listCars = jest.fn().mockResolvedValue([]);
    const provisionCar = jest.fn().mockResolvedValue(baseCar);

    await expect(ensureDriverCar(
      {
        userId: 'driver-1',
        vehicleTier: 'Go Deluxe',
        location: { latitude: 21.5, longitude: -104.9 },
      },
      { listCars, provisionCar },
    )).resolves.toEqual(baseCar);

    expect(provisionCar).toHaveBeenCalledWith({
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
    const provisionCar = jest.fn().mockRejectedValue(new Error('ConditionalCheckFailedException'));

    await expect(ensureDriverCar(
      { userId: 'driver-1', vehicleTier: 'Go Deluxe' },
      { listCars, provisionCar },
    )).resolves.toEqual(baseCar);

    expect(provisionCar).toHaveBeenCalledTimes(1);
    expect(listCars).toHaveBeenCalledTimes(2);
  });

  it('fails closed when more than one vehicle shares the same Cognito subject', async () => {
    const listCars = jest.fn().mockResolvedValue([
      baseCar,
      { ...baseCar, id: 'duplicate-car' },
    ]);

    await expect(ensureDriverCar(
      { userId: 'driver-1', vehicleTier: 'Go Deluxe' },
      { listCars, provisionCar: jest.fn() },
    )).rejects.toThrow('DUPLICATE_DRIVER_CARS');
  });
});
