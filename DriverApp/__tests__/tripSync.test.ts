import type { Car, Order } from '../src/types';
import {
  assessActiveTripSnapshot,
  getOrphanedActiveTripOrders,
  shouldCommitOrderDiscoveryResult,
} from '../src/utils/tripSync';

const order: Order = {
  id: 'order-1',
  type: 'Go Deluxe',
  status: 'ACCEPTED',
  userId: 'passenger-1',
  originLatitude: 21.5,
  originLongitude: -104.9,
  destLatitude: 21.4,
  destLongitude: -104.8,
  carId: 'car-1',
};

const car: Car = {
  id: 'car-1',
  type: 'Go Deluxe',
  isActive: true,
  userId: 'driver-1',
  orderID: 'order-1',
};

describe('active trip canonical assignment', () => {
  it('keeps one canonical trip and identifies every extra active Order', () => {
    const orphaned = getOrphanedActiveTripOrders([
      order,
      { ...order, id: 'order-2', status: 'ARRIVED' },
      { ...order, id: 'order-3', status: 'IN_PROGRESS' },
      { ...order, id: 'order-4', status: 'COMPLETED' },
    ], order.id);

    expect(orphaned.map(item => item.id)).toEqual(['order-2', 'order-3']);
  });

  it('accepts only a matching active Order and Car pointer', () => {
    expect(assessActiveTripSnapshot({
      activeOrderId: order.id,
      expectedCarId: car.id,
      order,
      car,
    })).toMatchObject({ kind: 'valid' });
  });

  it('rejects a ghost accepted order when Car points elsewhere', () => {
    expect(assessActiveTripSnapshot({
      activeOrderId: order.id,
      expectedCarId: car.id,
      order,
      car: { ...car, orderID: 'order-2' },
    })).toMatchObject({ kind: 'invalid', reason: 'car_pointer_mismatch' });
  });

  it.each([
    ['CANCELLED', 'order_cancelled'],
    ['COMPLETED', 'order_completed'],
  ] as const)('recognizes terminal status %s', (status, reason) => {
    expect(assessActiveTripSnapshot({
      activeOrderId: order.id,
      expectedCarId: car.id,
      order: { ...order, status },
      car: { ...car, orderID: null },
    })).toMatchObject({ kind: 'terminal', reason });
  });
});

describe('order discovery generation guard', () => {
  it('commits only a current result while no acceptance or trip is active', () => {
    expect(shouldCommitOrderDiscoveryResult({
      requestGeneration: 3,
      currentGeneration: 3,
      acceptanceInProgress: false,
      activeOrder: null,
    })).toBe(true);
  });

  it.each([
    { requestGeneration: 2, currentGeneration: 3, acceptanceInProgress: false, activeOrder: null },
    { requestGeneration: 3, currentGeneration: 3, acceptanceInProgress: true, activeOrder: null },
    { requestGeneration: 3, currentGeneration: 3, acceptanceInProgress: false, activeOrder: order },
  ])('discards a stale/incompatible result %#', (state) => {
    expect(shouldCommitOrderDiscoveryResult(state)).toBe(false);
  });
});
