import { useOrderStore } from '../src/store/useOrderStore';
import { ORDER_DECLINE_COOLDOWN_MS } from '../src/utils/orderDiscovery';
import type { Order } from '../src/types';

const order: Order = {
  id: 'order-cooldown',
  type: 'Go Deluxe',
  status: 'PENDING',
  userId: 'passenger-1',
  originLatitude: 21.5,
  originLongitude: -104.9,
  destLatitude: 21.4,
  destLongitude: -104.8,
  carId: null,
};

describe('order queue decline cooldown invariant', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    useOrderStore.setState({
      activeOrder: null,
      ordersQueue: [],
      declinedOrderTimestamps: {},
    });
  });

  it('blocks a stale full-queue replacement that finishes after decline', () => {
    jest.spyOn(Date, 'now').mockReturnValue(10_000);
    useOrderStore.getState().declineOrder(order.id);

    // Simulates polling/push resolving with a snapshot captured before decline.
    useOrderStore.getState().setOrdersQueue([order]);

    expect(useOrderStore.getState().ordersQueue).toEqual([]);
  });

  it('allows the order only after all 120 seconds have elapsed', () => {
    const declinedAt = 10_000;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(declinedAt);
    useOrderStore.getState().declineOrder(order.id);

    nowSpy.mockReturnValue(declinedAt + ORDER_DECLINE_COOLDOWN_MS - 1);
    useOrderStore.getState().setOrdersQueue([order]);
    expect(useOrderStore.getState().ordersQueue).toEqual([]);

    nowSpy.mockReturnValue(declinedAt + ORDER_DECLINE_COOLDOWN_MS);
    useOrderStore.getState().setOrdersQueue([order]);
    expect(useOrderStore.getState().ordersQueue).toEqual([order]);
  });

  it('deduplicates simultaneous polling, push, and subscription results', () => {
    useOrderStore.getState().setOrdersQueue([order, order]);
    useOrderStore.getState().addOrderToQueue(order);
    useOrderStore.getState().upsertOrderInQueue(order);

    expect(useOrderStore.getState().ordersQueue).toHaveLength(1);
    expect(useOrderStore.getState().ordersQueue[0].id).toBe(order.id);
  });

  it('discards stale polling and subscription queue writes during an active trip', () => {
    const activeOrder: Order = {
      ...order,
      id: 'active-order',
      status: 'ACCEPTED',
      carId: 'car-1',
    };
    useOrderStore.setState({ activeOrder, ordersQueue: [] });

    useOrderStore.getState().setOrdersQueue([order]);
    useOrderStore.getState().addOrderToQueue(order);
    useOrderStore.getState().upsertOrderInQueue(order);

    expect(useOrderStore.getState().activeOrder).toEqual(activeOrder);
    expect(useOrderStore.getState().ordersQueue).toEqual([]);
  });

  it('removes one queue item without resetting the active trip', () => {
    const activeOrder: Order = {
      ...order,
      id: 'active-order',
      status: 'ACCEPTED',
      carId: 'car-1',
    };
    useOrderStore.setState({ activeOrder, ordersQueue: [order] });

    useOrderStore.getState().removeOrderFromQueue(order.id);

    expect(useOrderStore.getState().activeOrder).toEqual(activeOrder);
    expect(useOrderStore.getState().ordersQueue).toEqual([]);
  });
});
