import assert from 'node:assert/strict';
import test from 'node:test';
import { DriverService } from '../src/service.js';

const tables = Object.fromEntries(
  ['idempotency', 'car', 'runtime', 'audit', 'locationOutbox'].map(name => [name, `test-${name}`]),
);

class RuntimeRepository {
  constructor() {
    this.car = { id: 'car-1', userId: 'driver-1', isActive: false, orderID: null, type: 'Go Select' };
    this.provider = {
      id: 'provider-1', userId: 'driver-1', status: 'APPROVED', isBlocked: false,
      stripeAccountStatus: 'ACTIVE', stripePayoutsEnabled: true, stripeBackupMethodStatus: 'ACTIVE',
    };
    this.lock = null;
    this.plans = [];
  }
  async getProvider() { return this.provider; }
  async getCar() { return { ...this.car }; }
  async getDriverLock() { return this.lock; }
  async getIdempotency() { return null; }
  async executeTransaction(plan) {
    this.plans.push(plan);
    const update = plan.transactItems.find(item => item.Update?.TableName === tables.car)?.Update;
    const values = update.ExpressionAttributeValues;
    this.car = {
      ...this.car,
      ...(values[':isActive'] !== undefined ? { isActive: values[':isActive'] } : {}),
      ...(values[':lat'] !== undefined ? { latitude: values[':lat'], longitude: values[':lng'] } : {}),
      ...(values[':heading'] !== undefined ? { heading: values[':heading'] } : {}),
      updatedAt: values[':now'],
    };
  }
}

const serviceFor = repository => new DriverService({
  repository,
  tables,
  clock: () => new Date('2026-01-02T03:04:05.000Z'),
});

test('availability response returns the committed canonical car and pending location projection', async () => {
  const repository = new RuntimeRepository();
  const result = await serviceFor(repository).updateAvailability('driver-1', {
    carId: 'car-1', isAvailable: true, latitude: 21.5, longitude: -104.9,
    heading: 45, idempotencyKey: 'available-1',
  });

  assert.deepEqual(result, {
    carId: 'car-1',
    isAvailable: true,
    updatedAt: '2026-01-02T03:04:05.000Z',
    locationProjection: 'PENDING',
    replayed: false,
    car: {
      id: 'car-1', userId: 'driver-1', isActive: true, orderID: null, type: 'Go Select',
      latitude: 21.5, longitude: -104.9, heading: 45, updatedAt: '2026-01-02T03:04:05.000Z',
    },
  });
  assert.equal(repository.plans[0].operation, 'UPDATE_AVAILABILITY');
});

test('location response is canonical and nearby DynamoDB state is immediately synchronized', async () => {
  const repository = new RuntimeRepository();
  repository.car.isActive = true;
  const result = await serviceFor(repository).updateLocation('driver-1', {
    carId: 'car-1', latitude: 21.51, longitude: -104.91, heading: 90, accuracy: 3,
    timestamp: '2026-01-02T03:04:00.000Z', idempotencyKey: 'location-1',
  });

  assert.equal(result.isAvailable, true);
  assert.equal(result.locationProjection, 'PENDING');
  assert.equal(result.nearbyProjection, 'SYNCED');
  assert.equal(result.car.latitude, 21.51);
  assert.equal(result.car.longitude, -104.91);
  assert.equal(repository.plans[0].operation, 'UPDATE_LOCATION');
});

test('location heartbeat keeps an assigned car out of nearby projection', async () => {
  const repository = new RuntimeRepository();
  repository.car = { ...repository.car, isActive: true, orderID: 'order-active', updatedAt: '2026-01-02T03:00:00.000Z' };

  const result = await serviceFor(repository).updateLocation('driver-1', {
    carId: 'car-1', latitude: 21.51, longitude: -104.91,
    timestamp: '2026-01-02T03:04:00.000Z', idempotencyKey: 'busy-location-1',
  });
  const outbox = repository.plans[0].transactItems.find(item => item.Put?.TableName === tables.locationOutbox).Put.Item;

  assert.equal(result.isAvailable, false);
  assert.equal(outbox.isAvailable, false);
  const carUpdate = repository.plans[0].transactItems.find(item => item.Update?.TableName === tables.car).Update;
  assert.match(carUpdate.ConditionExpression, /#orderID = :expectedOrderID/);
  assert.equal(carUpdate.ExpressionAttributeValues[':expectedOrderID'], 'order-active');
  const usedValues = new Set(`${carUpdate.UpdateExpression} ${carUpdate.ConditionExpression}`.match(/:[A-Za-z0-9_]+/g));
  assert.deepEqual(new Set(Object.keys(carUpdate.ExpressionAttributeValues)), usedValues, 'DynamoDB rejects unused expression values');
});

test('runtime writes use the observed Car revision and availability as optimistic concurrency guards', async () => {
  const repository = new RuntimeRepository();
  repository.car = { ...repository.car, isActive: true, updatedAt: '2026-01-02T03:00:00.000Z' };

  await serviceFor(repository).updateLocation('driver-1', {
    carId: 'car-1', latitude: 21.51, longitude: -104.91,
    timestamp: '2026-01-02T03:04:00.000Z', idempotencyKey: 'location-guarded',
  });
  const update = repository.plans[0].transactItems.find(item => item.Update?.TableName === tables.car).Update;

  assert.match(update.ConditionExpression, /#isActive = :expectedIsActive/);
  assert.match(update.ConditionExpression, /#updatedAt = :expectedUpdatedAt/);
  assert.match(update.ConditionExpression, /attribute_not_exists\(#orderID\)/);
  assert.equal(update.ExpressionAttributeValues[':expectedIsActive'], true);
  assert.equal(update.ExpressionAttributeValues[':expectedUpdatedAt'], '2026-01-02T03:00:00.000Z');
});

test('runtime projection timestamps advance beyond the observed Car revision', async () => {
  const repository = new RuntimeRepository();
  repository.car = { ...repository.car, isActive: true, updatedAt: '2026-01-02T03:05:00.000Z' };

  const result = await serviceFor(repository).updateLocation('driver-1', {
    carId: 'car-1', latitude: 21.51, longitude: -104.91,
    timestamp: '2026-01-02T03:04:00.000Z', idempotencyKey: 'location-monotonic',
  });

  assert.equal(result.updatedAt, '2026-01-02T03:05:00.001Z');
  const outbox = repository.plans[0].transactItems.find(item => item.Put?.TableName === tables.locationOutbox).Put.Item;
  assert.equal(outbox.occurredAt, result.updatedAt);
});

test('availability cannot deactivate an assigned car outside a trip transition', async () => {
  const repository = new RuntimeRepository();
  repository.car = { ...repository.car, isActive: true, orderID: 'order-active' };
  repository.lock = { driverSub: 'driver-1', carId: 'car-1', orderId: 'order-active' };
  repository.getOrder = async () => ({ id: 'order-active', carId: 'car-1', status: 'IN_PROGRESS' });

  await assert.rejects(
    serviceFor(repository).updateAvailability('driver-1', {
      carId: 'car-1', isAvailable: false, idempotencyKey: 'hide-active-trip',
    }),
    error => error.code === 'ACTIVE_TRIP_EXISTS' && error.statusCode === 409,
  );
  assert.equal(repository.plans.length, 0);
});

test('nearby output hydrates canonical Cars and includes only approved providers', async () => {
  const cars = [
    { id: 'car-1', userId: 'driver-1', latitude: 21.5, longitude: -104.9, heading: 30, type: 'Go Select', isActive: true, orderID: null },
    { id: 'car-2', userId: 'private-driver-sub', latitude: 21.6, longitude: -104.8, heading: null, type: 'Go Taxi', isActive: true, orderID: null },
  ];
  const repository = {
    async getCar(carId) { return cars.find(car => car.id === carId) ?? null; },
    async getProvider(driverSub) {
      if (driverSub === 'driver-1') return {
        username: 'Conductor Uno', status: 'APPROVED', rating: 4.9, vehicleModel: 'Sedan', autoColor: 'Negro', vehiclePlate: 'ABC-123', vehicleTier: 'Go Select',
      };
      return null;
    },
  };
  const service = new DriverService({
    repository,
    nearbyRepository: { async listNearbyDrivers() { return cars; } },
    tables: {},
  });

  const result = await service.listNearbyDrivers({ latitude: 21.5, longitude: -104.9, radiusKm: 10, limit: 50 });

  assert.deepEqual(result, {
    success: true,
    total: 1,
    drivers: [
      {
        id: 'car-1', lat: 21.5, lng: -104.9, heading: 30, name: 'Conductor Uno', rating: 4.9,
        vehicle: { model: 'Sedan', color: 'Negro', plate: 'ABC-123' }, type: 'Go Select',
      },
    ],
  });
  assert.equal(JSON.stringify(result).includes('private-driver-sub'), false);
});
