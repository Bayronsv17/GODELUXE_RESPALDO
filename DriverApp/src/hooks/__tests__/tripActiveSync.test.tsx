import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type { Car, DriverActiveTripSnapshot, Order } from '../../types';
import { getActiveDriverTrip } from '../../services/driverApiService';
import { useOfflineQueueStore } from '../../store/useOfflineQueueStore';
import { useOrderStore } from '../../store/useOrderStore';
import { useActiveTrip } from '../useActiveTrip';
import { areSnapshotsCanonicallyEqual, useTripRecovery } from '../useTripRecovery';

jest.mock('../../services/driverApiService', () => ({
  getActiveDriverTrip: jest.fn(),
}));

jest.mock('../../services/dndService', () => ({
  enterDrivingMode: jest.fn(async () => undefined),
  exitDrivingMode: jest.fn(async () => undefined),
}));

jest.mock('../../utils/secureDiagnostics', () => ({
  logOrderDiagnostic: jest.fn(),
}));

const mockGetActiveDriverTrip = jest.mocked(getActiveDriverTrip);

const car: Car = {
  id: 'car-1',
  type: 'Go Deluxe',
  userId: 'driver-1',
  isActive: true,
  orderID: 'order-1',
  latitude: 21.5,
  longitude: -104.9,
  heading: null,
};

const order: Order = {
  id: 'order-1',
  type: 'Go Deluxe',
  status: 'IN_PROGRESS',
  userId: 'passenger-1',
  carId: car.id,
  originLatitude: 21.5,
  originLongitude: -104.9,
  destLatitude: 21.6,
  destLongitude: -104.8,
  updatedAt: '2026-09-03T10:00:00.000Z',
};

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

describe('active trip synchronization', () => {
  let tree: renderer.ReactTestRenderer | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    useOrderStore.getState().resetOrderState();
    useOfflineQueueStore.setState({ isConnected: true });
  });

  afterEach(() => {
    act(() => tree?.unmount());
    tree = undefined;
  });

  it('compares JSON snapshots independently of key order and null omission', () => {
    expect(areSnapshotsCanonicallyEqual(
      { id: 'car-1', orderID: null, nested: { active: true, heading: undefined } },
      { nested: { heading: null, active: true }, id: 'car-1' },
    )).toBe(true);
    expect(areSnapshotsCanonicallyEqual(
      { id: 'car-1', isActive: true },
      { id: 'car-1', isActive: false },
    )).toBe(false);
  });

  it('does not replace canonically equal car or order snapshots during polling', async () => {
    const setCar = jest.fn();
    const currentOrder = { ...order, preferences: ['quiet_ride' as const] };
    useOrderStore.setState({ activeOrder: currentOrder, driverStatus: 'STARTED' });
    mockGetActiveDriverTrip.mockResolvedValue({
      car: { ...car },
      order: { ...currentOrder, preferences: [...currentOrder.preferences] },
    });

    const Harness = () => {
      useActiveTrip({ car, setCar, clearTravelInfo: jest.fn() });
      return null;
    };

    await act(async () => {
      tree = renderer.create(<Harness />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockGetActiveDriverTrip).toHaveBeenCalledTimes(1);
    expect(setCar).not.toHaveBeenCalled();
    expect(useOrderStore.getState().activeOrder).toBe(currentOrder);
  });

  it('still applies a canonically changed car snapshot during polling', async () => {
    const setCar = jest.fn();
    const changedCar = { ...car, heading: 90 };
    useOrderStore.setState({ activeOrder: order, driverStatus: 'STARTED' });
    mockGetActiveDriverTrip.mockResolvedValue({ car: changedCar, order: { ...order } });

    const Harness = () => {
      useActiveTrip({ car, setCar, clearTravelInfo: jest.fn() });
      return null;
    };

    await act(async () => {
      tree = renderer.create(<Harness />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(setCar).toHaveBeenCalledTimes(1);
    expect(setCar).toHaveBeenCalledWith(changedCar);
  });

  it('aborts and discards a poll that started before the trip completed', async () => {
    const pending = deferred<DriverActiveTripSnapshot>();
    const setCar = jest.fn();
    useOrderStore.setState({ activeOrder: order, driverStatus: 'STARTED' });
    mockGetActiveDriverTrip.mockReturnValue(pending.promise);

    const Harness = () => {
      useActiveTrip({ car, setCar, clearTravelInfo: jest.fn() });
      return null;
    };

    act(() => {
      tree = renderer.create(<Harness />);
    });
    expect(mockGetActiveDriverTrip).toHaveBeenCalledTimes(1);
    const signal = mockGetActiveDriverTrip.mock.calls[0][1]!;

    act(() => {
      useOrderStore.setState({ activeOrder: null, driverStatus: 'OFFLINE' });
    });
    expect(signal.aborted).toBe(true);

    await act(async () => {
      pending.resolve({ car: { ...car }, order: { ...order } });
      await pending.promise;
      await Promise.resolve();
    });

    expect(useOrderStore.getState().activeOrder).toBeNull();
    expect(useOrderStore.getState().driverStatus).toBe('OFFLINE');
    expect(setCar).not.toHaveBeenCalled();
  });

  it('discards an older poll when the same order receives a newer updatedAt', async () => {
    const stale = deferred<DriverActiveTripSnapshot>();
    const current = deferred<DriverActiveTripSnapshot>();
    const setCar = jest.fn();
    const newerOrder = {
      ...order,
      status: 'ARRIVED' as const,
      updatedAt: '2026-09-03T10:01:00.000Z',
    };
    useOrderStore.setState({ activeOrder: order, driverStatus: 'STARTED' });
    mockGetActiveDriverTrip
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(current.promise);

    const Harness = () => {
      useActiveTrip({ car, setCar, clearTravelInfo: jest.fn() });
      return null;
    };

    act(() => {
      tree = renderer.create(<Harness />);
    });
    const staleSignal = mockGetActiveDriverTrip.mock.calls[0][1]!;

    act(() => {
      useOrderStore.setState({ activeOrder: newerOrder, driverStatus: 'ARRIVED' });
    });
    expect(staleSignal.aborted).toBe(true);
    expect(mockGetActiveDriverTrip).toHaveBeenCalledTimes(2);

    await act(async () => {
      stale.resolve({ car: { ...car }, order: { ...order } });
      await stale.promise;
      await Promise.resolve();
    });

    expect(useOrderStore.getState().activeOrder).toBe(newerOrder);
    expect(useOrderStore.getState().driverStatus).toBe('ARRIVED');
    expect(setCar).not.toHaveBeenCalled();

    await act(async () => {
      current.resolve({ car: { ...car }, order: { ...newerOrder } });
      await current.promise;
      await Promise.resolve();
    });
  });

  it('deduplicates recovery car state and versions a newer car bootstrap', async () => {
    const first = deferred<DriverActiveTripSnapshot>();
    const setCar = jest.fn();
    const clearTravelInfo = jest.fn();
    let recovery!: ReturnType<typeof useTripRecovery>;
    const secondCar: Car = { ...car, id: 'car-2', orderID: null, isActive: false };
    const initialCar: Car = { ...car, orderID: null, isActive: false };
    mockGetActiveDriverTrip
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ car: { ...secondCar }, order: null });

    const Harness = () => {
      recovery = useTripRecovery({ setCar, clearTravelInfo });
      return null;
    };
    act(() => {
      tree = renderer.create(<Harness />);
    });

    const staleBootstrap = recovery.bootstrapOpenOrders(initialCar);
    const staleSignal = mockGetActiveDriverTrip.mock.calls[0][1]!;
    await act(async () => {
      await recovery.bootstrapOpenOrders(secondCar);
    });

    expect(staleSignal.aborted).toBe(true);
    expect(setCar).not.toHaveBeenCalled();

    await act(async () => {
      first.resolve({ car: { ...initialCar, heading: 180 }, order: null });
      await staleBootstrap;
    });

    expect(setCar).not.toHaveBeenCalled();
  });
});
