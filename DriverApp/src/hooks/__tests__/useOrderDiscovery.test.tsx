import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState } from 'react-native';
import { DriverApiError, listDriverOffers } from '../../services/driverApiService';
import { useOfflineQueueStore } from '../../store/useOfflineQueueStore';
import { useOrderStore } from '../../store/useOrderStore';
import type { Car, DriverOfferPage, Order } from '../../types';
import { useOrderDiscovery } from '../useOrderDiscovery';

jest.mock('../../services/driverApiService', () => {
  const actual = jest.requireActual('../../services/driverApiService');
  return { ...actual, listDriverOffers: jest.fn(), declineDriverOffer: jest.fn() };
});
jest.mock('../../services/pushNotificationService', () => ({
  clearPendingOrderPush: jest.fn(async () => undefined),
  consumePendingOrderPush: jest.fn(async () => null),
  registerOrderPushListener: jest.fn(() => jest.fn()),
}));
jest.mock('../../utils/secureDiagnostics', () => ({ logOrderDiagnostic: jest.fn() }));

const car: Car = {
  id: 'car-1', type: 'Go Deluxe', userId: 'driver-1', isActive: true,
  latitude: 21.5, longitude: -104.9, orderID: null,
};
const order: Order = {
  createdAt: '2026-09-05T00:00:00.000Z',
  id: 'order-1', type: 'Go Deluxe', status: 'PENDING', userId: 'passenger-1', carId: null,
  originLatitude: 21.5, originLongitude: -104.9, destLatitude: 21.6, destLongitude: -104.8,
};
const position = { latitude: 21.5, longitude: -104.9 };
const mockListOffers = jest.mocked(listDriverOffers);
const deferred = () => {
  let resolve!: (page: DriverOfferPage) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<DriverOfferPage>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

describe('driver offer discovery', () => {
  let tree: renderer.ReactTestRenderer | undefined;
  let result: ReturnType<typeof useOrderDiscovery>;
  const Harness = ({ enabled = true, location = position }: {
    enabled?: boolean;
    location?: typeof position | null;
  }) => {
    result = useOrderDiscovery({ enabled, car, activeOrder: null, driverLocation: location, vehicleTier: 'Go Deluxe' });
    return null;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-09-05T00:00:00.000Z'));
    jest.clearAllMocks();
    useOrderStore.getState().resetOrderState();
    useOfflineQueueStore.setState({ isConnected: true });
    mockListOffers.mockResolvedValue({ items: [], nextToken: null });
  });
  afterEach(() => {
    act(() => tree?.unmount());
    tree = undefined;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('filters far pickups and removes offers immediately when GPS moves away', async () => {
    mockListOffers.mockResolvedValueOnce({ items: [order, { ...order, id: 'far', originLatitude: 22 }], nextToken: null });
    await act(async () => { tree = renderer.create(<Harness />); });
    expect(useOrderStore.getState().ordersQueue).toEqual([order]);
    act(() => { tree!.update(<Harness location={{ latitude: 22, longitude: -104.9 }} />); });
    expect(useOrderStore.getState().ordersQueue).toEqual([]);
  });

  it('exposes server failures, clears stale offers, and recovers on the next poll', async () => {
    useOrderStore.getState().setOrdersQueue([order]);
    mockListOffers.mockRejectedValueOnce(new DriverApiError('Unexpected server error', { status: 500 }));
    await act(async () => { tree = renderer.create(<Harness />); });
    expect(result!.hasDiscoveryError).toBe(true);
    expect(useOrderStore.getState().ordersQueue).toEqual([]);

    mockListOffers.mockResolvedValueOnce({ items: [order], nextToken: null });
    await act(async () => { jest.advanceTimersByTime(5000); });
    expect(result!.hasDiscoveryError).toBe(false);
    expect(useOrderStore.getState().ordersQueue).toEqual([order]);
  });

  it('retains an in-flight offer response across GPS updates and polls with the latest position', async () => {
    const pending = deferred();
    mockListOffers.mockReturnValueOnce(pending.promise);
    await act(async () => { tree = renderer.create(<Harness />); });
    const updatedLocation = { latitude: 21.51, longitude: -104.91 };
    act(() => { tree!.update(<Harness location={updatedLocation} />); });
    expect(mockListOffers).toHaveBeenCalledTimes(1);
    expect(mockListOffers.mock.calls[0][0].signal!.aborted).toBe(false);

    await act(async () => { pending.resolve({ items: [order], nextToken: null }); });
    expect(useOrderStore.getState().ordersQueue).toEqual([order]);
    await act(async () => { jest.advanceTimersByTime(5000); });
    expect(mockListOffers).toHaveBeenLastCalledWith(expect.objectContaining(updatedLocation));
  });

  it('aborts the old shift query and ignores its late failure after a new shift starts', async () => {
    const old = deferred();
    mockListOffers.mockReturnValueOnce(old.promise);
    await act(async () => { tree = renderer.create(<Harness />); });
    const oldSignal = mockListOffers.mock.calls[0][0].signal!;
    act(() => { tree!.update(<Harness enabled={false} />); });
    expect(oldSignal.aborted).toBe(true);

    mockListOffers.mockResolvedValueOnce({ items: [order], nextToken: null });
    await act(async () => { tree!.update(<Harness />); });
    await act(async () => { old.reject(new Error('late server error')); });
    expect(result!.hasDiscoveryError).toBe(false);
    expect(useOrderStore.getState().ordersQueue).toEqual([order]);
  });

  it('aborts and discards offers when live location is lost', async () => {
    const pending = deferred();
    mockListOffers.mockReturnValueOnce(pending.promise);
    await act(async () => { tree = renderer.create(<Harness />); });
    act(() => { tree!.update(<Harness location={null} />); });
    expect(mockListOffers.mock.calls[0][0].signal!.aborted).toBe(true);
    await act(async () => { pending.resolve({ items: [order], nextToken: null }); });
    expect(useOrderStore.getState().ordersQueue).toEqual([]);
  });

  it('refreshes immediately when returning from the passenger app', async () => {
    const listener = jest.spyOn(AppState, 'addEventListener');
    await act(async () => { tree = renderer.create(<Harness />); });
    mockListOffers.mockResolvedValueOnce({ items: [order], nextToken: null });
    await act(async () => { listener.mock.calls[0][1]('active'); });
    expect(mockListOffers).toHaveBeenCalledTimes(2);
    expect(useOrderStore.getState().ordersQueue).toEqual([order]);
  });

  it('discards old, undated, assigned and cancelled offers even if updated recently', async () => {
    const old = { ...order, id: 'old', createdAt: '2026-09-04T00:00:00.000Z', updatedAt: order.createdAt };
    mockListOffers.mockResolvedValue({ items: [old, { ...order, id: 'undated', createdAt: null },
      { ...order, id: 'cancelled', status: 'CANCELLED' }, { ...order, id: 'assigned', carId: 'other' }, order], nextToken: null });
    await act(async () => { tree = renderer.create(<Harness />); });
    expect(useOrderStore.getState().ordersQueue).toEqual([order]);
  });

  it('removes a visible offer at its deadline while the next poll is still pending', async () => {
    mockListOffers.mockResolvedValueOnce({ items: [order], nextToken: null });
    await act(async () => { tree = renderer.create(<Harness />); });
    mockListOffers.mockReturnValue(deferred().promise);
    await act(async () => { jest.advanceTimersByTime(60_000); });
    expect(useOrderStore.getState().ordersQueue).toEqual([]);
  });

  it('reconciles availability when the server rejects a locally online driver', async () => {
    const recover = jest.fn(async () => useOrderStore.getState().setDriverStatus('OFFLINE'));
    mockListOffers.mockRejectedValueOnce(new DriverApiError('not available', { code: 'DRIVER_NOT_AVAILABLE', status: 409 }));
    const RecoveryHarness = () => {
      result = useOrderDiscovery({ enabled: true, car, activeOrder: null, driverLocation: position, vehicleTier: 'Go Deluxe', onAvailabilityConflict: recover });
      return null;
    };
    await act(async () => { tree = renderer.create(<RecoveryHarness />); });
    expect(recover).toHaveBeenCalledTimes(1);
    expect(useOrderStore.getState().driverStatus).toBe('OFFLINE');
    expect(useOrderStore.getState().ordersQueue).toEqual([]);
  });
});
