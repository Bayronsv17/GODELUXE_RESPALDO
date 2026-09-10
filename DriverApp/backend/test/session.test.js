import assert from 'node:assert/strict';
import test from 'node:test';
import { DriverService } from '../src/service.js';
import { hashSessionToken } from '../src/session.js';

class SessionRepository {
  constructor() {
    this.provider = { id: 'provider-1', userId: 'driver-1', status: 'APPROVED' };
    this.session = null;
    this.car = { id: 'car-1', userId: 'driver-1', type: 'Go Select', isActive: true, orderID: null };
    this.lock = null;
    this.lastPlan = null;
  }
  async getProvider() { return this.provider; }
  async getCar() { return this.car && { ...this.car }; }
  async getDriverLock() { return this.lock; }
  async getDriverSession() { return this.session && { ...this.session }; }
  async claimDriverSession(driverSub, session) {
    this.session = { driverSub, ...session };
    return { ...this.session };
  }
  async touchDriverSession(_driverSub, expected, patch) {
    if (!this.session || this.session.sessionId !== expected.sessionId || this.session.sessionTokenHash !== expected.sessionTokenHash) return null;
    this.session = { ...this.session, ...patch };
    return { ...this.session };
  }
  async releaseDriverSession(_driverSub, expected) {
    if (!this.session || this.session.sessionId !== expected.sessionId || this.session.sessionTokenHash !== expected.sessionTokenHash) return false;
    this.session = null;
    return true;
  }
  async getIdempotency() { return null; }
  async executeTransaction(plan) {
    this.lastPlan = plan;
    this.car = { ...plan.result.car };
  }
}

const createService = repository => {
  let tick = 0;
  return new DriverService({
    repository,
    tables: {},
    clock: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)),
  });
};

test('claim stores only the token hash and validate refreshes the active session', async () => {
  const repository = new SessionRepository();
  const service = createService(repository);
  const input = { sessionId: 'device-a', sessionToken: 'secret-a', fcmToken: 'fcm-a' };

  const claimed = await service.claimDriverSession('driver-1', input);
  const validated = await service.touchDriverSession('driver-1', input, { allowClaim: true });

  assert.equal(claimed.code, 'SESSION_CLAIMED');
  assert.equal(validated.code, 'SESSION_ACTIVE');
  assert.equal(repository.session.sessionToken, undefined);
  assert.equal(repository.session.sessionTokenHash, hashSessionToken('secret-a'));
  assert.equal(repository.session.fcmToken, 'fcm-a');
  assert.notEqual(validated.session.activeSessionLastSeenAt, claimed.session.activeSessionLastSeenAt);
});

test('a new claim replaces the device and the previous token is rejected', async () => {
  const repository = new SessionRepository();
  const service = createService(repository);
  const oldSession = { sessionId: 'device-a', sessionToken: 'secret-a' };
  const newSession = { sessionId: 'device-b', sessionToken: 'secret-b' };

  await service.claimDriverSession('driver-1', oldSession);
  await service.claimDriverSession('driver-1', newSession);

  await assert.rejects(
    service.touchDriverSession('driver-1', oldSession, { allowClaim: true }),
    error => error.code === 'SESSION_REPLACED' && error.statusCode === 403,
  );
  const current = await service.touchDriverSession('driver-1', newSession, { allowClaim: true });
  assert.equal(current.session.activeSessionId, 'device-b');
});

test('release is conditional and cannot close a replacement session', async () => {
  const repository = new SessionRepository();
  const service = createService(repository);
  await service.claimDriverSession('driver-1', { sessionId: 'device-b', sessionToken: 'secret-b' });

  const staleRelease = await service.releaseDriverSession('driver-1', { sessionId: 'device-a', sessionToken: 'secret-a' });
  assert.deepEqual(staleRelease, { ok: true, skipped: true, code: 'SESSION_NOT_ACTIVE' });
  assert.equal(repository.session.sessionId, 'device-b');

  const released = await service.releaseDriverSession('driver-1', { sessionId: 'device-b', sessionToken: 'secret-b' });
  assert.deepEqual(released, { ok: true, code: 'SESSION_RELEASED' });
  assert.equal(repository.session, null);
});

test('release deactivates the canonical vehicle before removing the session', async () => {
  const repository = new SessionRepository();
  const service = createService(repository);
  await service.claimDriverSession('driver-1', { sessionId: 'device-a', sessionToken: 'secret-a' });

  const result = await service.releaseDriverSession('driver-1', {
    sessionId: 'device-a', sessionToken: 'secret-a', carId: 'car-1',
  });

  assert.equal(result.code, 'SESSION_RELEASED');
  assert.equal(repository.lastPlan.operation, 'UPDATE_AVAILABILITY');
  assert.equal(repository.car.isActive, false);
  assert.equal(repository.session, null);
});

test('release cannot hide a vehicle or close a session while a canonical trip is active', async () => {
  const repository = new SessionRepository();
  repository.car.orderID = 'order-1';
  repository.lock = { driverSub: 'driver-1', carId: 'car-1', orderId: 'order-1' };
  const service = createService(repository);
  await service.claimDriverSession('driver-1', { sessionId: 'device-a', sessionToken: 'secret-a' });

  await assert.rejects(
    service.releaseDriverSession('driver-1', {
      sessionId: 'device-a', sessionToken: 'secret-a', carId: 'car-1',
    }),
    error => error.code === 'ACTIVE_TRIP_EXISTS' && error.statusCode === 409,
  );
  assert.equal(repository.session.sessionId, 'device-a');
  assert.equal(repository.car.isActive, true);
});

test('validate claims a session when no runtime row exists yet', async () => {
  const repository = new SessionRepository();
  const result = await createService(repository).touchDriverSession(
    'driver-1',
    { sessionId: 'device-a', sessionToken: 'secret-a' },
    { allowClaim: true },
  );

  assert.equal(result.code, 'SESSION_CLAIMED');
  assert.equal(repository.session.sessionId, 'device-a');
});

test('driver commands require the active device session and can initialize only an absent session', async () => {
  const repository = new SessionRepository();
  const service = createService(repository);
  const first = await service.executeWithDriverSession(
    'driver-1',
    { sessionId: 'device-a', sessionToken: 'secret-a', command: { value: 1 } },
    async command => command,
  );
  assert.deepEqual(first, { value: 1 });
  assert.equal(repository.session.sessionId, 'device-a');

  await service.claimDriverSession('driver-1', { sessionId: 'device-b', sessionToken: 'secret-b' });
  await assert.rejects(
    service.executeWithDriverSession(
      'driver-1',
      { sessionId: 'device-a', sessionToken: 'secret-a', command: { value: 2 } },
      async command => command,
    ),
    error => error.code === 'SESSION_REPLACED' && error.statusCode === 403,
  );
});
