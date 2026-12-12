jest.mock('../src/services/amplifyDataService', () => ({
  subscribeToOrder: jest.fn(),
  subscribeToCarPosition: jest.fn(),
  getOrderById: jest.fn(),
  getOrderStatusById: jest.fn(),
  updateOrderStatus: jest.fn(),
}));

jest.mock('../src/services/financialLedgerService', () => ({
  recordOrderCashPaymentCapture: jest.fn(),
  markOrderFinancialCanceled: jest.fn(),
}));

jest.mock('../src/services/paymentIntentService', () => ({
  capturePaymentIntent: jest.fn(),
  cancelPaymentIntent: jest.fn(),
}));

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useActiveTrip } from '../src/hooks/useActiveTrip';
import {
  subscribeToOrder,
  subscribeToCarPosition,
  getOrderById,
  getOrderStatusById,
  updateOrderStatus,
  type Order,
  type OrderStatus,
} from '../src/services/amplifyDataService';

const mockedSubscribeToOrder = jest.mocked(subscribeToOrder);
const mockedSubscribeToCarPosition = jest.mocked(subscribeToCarPosition);
const mockedGetOrderById = jest.mocked(getOrderById);
const mockedGetOrderStatusById = jest.mocked(getOrderStatusById);
const mockedUpdateOrderStatus = jest.mocked(updateOrderStatus);

const buildOrder = (status: OrderStatus): Order => ({
  id: 'order-1',
  userId: 'user-1',
  type: 'Go Black',
  fareTotal: 125.5,
  passengerUsername: 'passenger-1',
  preferences: null,
  originAddress: 'Origen demo',
  destAddress: 'Destino demo',
  originLatitude: 21.5,
  originLongitude: -104.89,
  destLatitude: 21.51,
  destLongitude: -104.88,
  status,
  carId: 'car-1',
  createdAt: '2026-04-23T00:00:00.000Z',
  updatedAt: '2026-04-23T00:00:00.000Z',
  providerRating: null,
  providerComment: null,
  providerReviewedAt: null,
});

const flushMicrotasks = async () => {
  await Promise.resolve();
};

const HookHarness = () => {
  useActiveTrip({
    orderId: 'order-1',
    driver: {
      id: 'driver-1',
      name: 'Driver Mock',
      rating: 4.9,
      vehicleType: 'UberX',
      licensePlate: 'ABC-123',
      eta: 3,
      latitude: 21.508,
      longitude: -104.896,
      carId: 'car-1',
    },
    origin: { latitude: 21.5, longitude: -104.89 },
    destination: { latitude: 21.51, longitude: -104.88 },
  });

  return null;
};

describe('useActiveTrip', () => {
  let renderer: ReactTestRenderer | null = null;

  beforeEach(() => {
    jest.useFakeTimers();
    mockedSubscribeToOrder.mockImplementation(() => ({
      unsubscribe: jest.fn(),
    }));
    mockedSubscribeToCarPosition.mockImplementation(() => ({
      unsubscribe: jest.fn(),
    }));
    mockedGetOrderById.mockImplementation(async () => buildOrder('ACCEPTED'));
    mockedGetOrderStatusById.mockImplementation(async () => buildOrder('ACCEPTED'));
    mockedUpdateOrderStatus.mockImplementation(async (_orderId, status) => buildOrder(status));
  });

  afterEach(() => {
    if (renderer) {
      act(() => {
        renderer?.unmount();
      });
      renderer = null;
    }
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('sincroniza lectura de orden en AppSync sin mutar estado automáticamente', async () => {
    await act(async () => {
      renderer = create(<HookHarness />);
      await flushMicrotasks();
    });

    expect(mockedUpdateOrderStatus).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(3_000);
      await flushMicrotasks();
    });

    expect(mockedSubscribeToOrder).toHaveBeenCalledWith('order-1', expect.any(Function));
    expect(mockedGetOrderById).toHaveBeenCalledWith('order-1');
    expect(mockedUpdateOrderStatus).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(23_000);
      await flushMicrotasks();
    });

    expect(mockedUpdateOrderStatus).not.toHaveBeenCalled();
  });
});