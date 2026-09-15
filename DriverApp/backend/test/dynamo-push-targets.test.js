import assert from 'node:assert/strict';
import test from 'node:test';
import { createDynamoPushTargetRepository } from '../src/adapters/dynamo-push-targets.js';

class ScanCommand { constructor(input) { this.input = input; } }
const sdk = {
  DynamoDBClient: class {},
  DynamoDBDocumentClient: { from: () => { throw new Error('injected client expected'); } },
  ScanCommand,
};

test('selects only available compatible cars with approved provider and active internal session token', async () => {
  let scanInput;
  const client = { async send(command) {
    scanInput = command.input;
    return { Items: [
      { driverSub: 'eligible', carId: 'car-eligible', isAvailable: true },
      { driverSub: 'busy', carId: 'car-busy', isAvailable: true },
      { driverSub: 'wrong-tier', carId: 'car-wrong-tier', isAvailable: true },
      { driverSub: 'blocked', carId: 'car-blocked', isAvailable: true },
      { driverSub: 'provider-token-only', carId: 'car-provider-token', isAvailable: true },
      { driverSub: 'runtime-off', carId: 'car-runtime-off', isAvailable: false },
    ] };
  } };
  const cars = {
    eligible: { latitude: 21.5, longitude: -104.9, id: 'car-eligible', userId: 'eligible', isActive: true, orderID: null, type: 'Select' },
    busy: { id: 'car-busy', userId: 'busy', isActive: true, orderID: 'order-active', type: 'Go Select' },
    'wrong-tier': { id: 'car-wrong-tier', userId: 'wrong-tier', isActive: true, orderID: null, type: 'Go Deluxe' },
    blocked: { id: 'car-blocked', userId: 'blocked', isActive: true, orderID: null, type: 'Go Select' },
    'provider-token-only': { id: 'car-provider-token', userId: 'provider-token-only', isActive: true, orderID: null, type: 'Go Select' },
  };
  const providers = Object.fromEntries(Object.keys(cars).map(driverSub => [driverSub, {
    id: `provider-${driverSub}`, userId: driverSub, status: 'APPROVED', isBlocked: driverSub === 'blocked',
    stripeAccountStatus: 'ACTIVE', stripePayoutsEnabled: true, stripeBackupMethodStatus: 'ACTIVE',
    fcmToken: `legacy-provider-token-${driverSub}`,
  }]));
  const sessions = {
    eligible: { sessionId: 'session-eligible', sessionTokenHash: 'hash', fcmToken: 'internal-session-token' },
    busy: { sessionId: 'session-busy', sessionTokenHash: 'hash', fcmToken: 'busy-token' },
    'wrong-tier': { sessionId: 'session-tier', sessionTokenHash: 'hash', fcmToken: 'tier-token' },
    blocked: { sessionId: 'session-blocked', sessionTokenHash: 'hash', fcmToken: 'blocked-token' },
    'provider-token-only': { sessionId: 'session-provider-token', sessionTokenHash: 'hash' },
  };
  const repository = {
    async getCar(carId) { return Object.values(cars).find(car => car.id === carId) ?? null; },
    async getProvider(driverSub) { return providers[driverSub] ?? null; },
    async getDriverSession(driverSub) { return sessions[driverSub] ?? null; },
    async getDriverBalance() { return null; },
  };
  const targets = await (await createDynamoPushTargetRepository({
    region: 'us-east-1', tables: { runtime: 'driver-runtime' },
  }, repository, client, sdk)).listEligiblePushTargets('Go Select', 'CARD');

  assert.deepEqual(targets, [{ latitude: 21.5, longitude: -104.9, driverSub: 'eligible', carId: 'car-eligible', fcmToken: 'internal-session-token' }]);
  assert.match(scanInput.FilterExpression, /#available = :true/);
  assert.equal(JSON.stringify(targets).includes('legacy-provider-token'), false);
});
