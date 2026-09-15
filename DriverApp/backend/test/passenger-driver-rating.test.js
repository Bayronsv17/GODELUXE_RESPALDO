import assert from 'node:assert/strict';
import test from 'node:test';
import { DriverService } from '../src/service.js';

const passenger = { sub: 'passenger-sub', username: 'passenger-name' };

class RatingRepository {
  constructor({ order, car, summary }) {
    this.order = order;
    this.car = car;
    this.summary = summary;
    this.summaryDriverSub = null;
  }

  async getOrder(orderId) { return orderId === this.order?.id ? { ...this.order } : null; }
  async getCar(carId) { return carId === this.car?.id ? { ...this.car } : null; }
  async getDriverRatingSummary(driverSub) {
    this.summaryDriverSub = driverSub;
    return this.summary ? { ...this.summary } : null;
  }
}

const serviceFor = repository => new DriverService({ repository, tables: {} });

test('serves the average and evaluated rating count for the passenger-owned assigned trip', async () => {
  const repository = new RatingRepository({
    order: { id: 'order-1', userId: passenger.sub, carId: 'car-1' },
    car: { id: 'car-1', userId: 'driver-sub' },
    summary: { ratingTotal: 19, ratingCount: 4 },
  });

  const response = await serviceFor(repository).getPassengerDriverRating(passenger, 'order-1');

  assert.deepEqual(response, { rating: 4.75, ratingCount: 4 });
  assert.equal(repository.summaryDriverSub, 'driver-sub');
  assert.equal(Object.hasOwn(response, 'driverId'), false);
});

test('returns a new-driver null rating and hides orders outside the passenger ownership boundary', async () => {
  const repository = new RatingRepository({
    order: { id: 'order-1', userId: passenger.username, carId: 'car-1' },
    car: { id: 'car-1', userId: 'driver-sub' },
    summary: { ratingTotal: 0, ratingCount: 0 },
  });

  assert.deepEqual(await serviceFor(repository).getPassengerDriverRating(passenger, 'order-1'), { rating: null, ratingCount: 0 });
  await assert.rejects(
    serviceFor(repository).getPassengerDriverRating({ sub: 'other-passenger', username: null }, 'order-1'),
    error => error.code === 'ORDER_NOT_FOUND',
  );
});

test('does not calculate a rating before a driver is assigned', async () => {
  const repository = new RatingRepository({
    order: { id: 'order-1', userId: passenger.sub, carId: null },
    car: null,
    summary: null,
  });

  await assert.rejects(
    serviceFor(repository).getPassengerDriverRating(passenger, 'order-1'),
    error => error.code === 'DRIVER_NOT_ASSIGNED',
  );
});
