import {
  evaluateOrderEligibility,
  getOrderDeclineCooldownRemaining,
  isOrderInDeclineCooldown,
  ORDER_DECLINE_COOLDOWN_MS,
  startOrderDiscoveryPolling,
} from '../src/utils/orderDiscovery';
import { Order } from '../src/types';

const makeOrder = (overrides: Partial<Order> = {}): Order => ({
  id: 'order-1',
  type: 'Go Deluxe',
  status: 'PENDING',
  userId: 'passenger-1',
  originLatitude: 21.5,
  originLongitude: -104.9,
  destLatitude: 21.6,
  destLongitude: -104.8,
  carId: null,
  ...overrides,
});

describe('order discovery eligibility', () => {
  it('keeps the decline active until the full 120 seconds have elapsed', () => {
    const declinedAt = 1_000;

    expect(getOrderDeclineCooldownRemaining(declinedAt, declinedAt + 119_999)).toBe(1);
    expect(isOrderInDeclineCooldown(declinedAt, declinedAt + 119_999)).toBe(true);
    expect(getOrderDeclineCooldownRemaining(declinedAt, declinedAt + 120_000)).toBe(0);
    expect(isOrderInDeclineCooldown(declinedAt, declinedAt + 120_000)).toBe(false);
  });

  it('includes a pending unassigned order with a compatible service', () => {
    expect(
      evaluateOrderEligibility({
        order: makeOrder(),
        vehicleTier: 'Go Deluxe',
        now: 10_000,
      }),
    ).toMatchObject({ eligible: true, reason: null });
  });

  it.each([
    ['not_pending', makeOrder({ status: 'ACCEPTED' })],
    ['has_carId', makeOrder({ carId: 'car-2' })],
    ['unknown_service_type', makeOrder({ type: 'VIAJE DESCONOCIDO' })],
    ['filtered_by_service', makeOrder({ type: 'Go Crew' })],
  ])('excludes an order with reason %s', (reason, order) => {
    expect(
      evaluateOrderEligibility({ order, vehicleTier: 'Go Deluxe' }),
    ).toMatchObject({
      eligible: false,
      reason,
    });
  });

  it('reports the remaining decline cooldown', () => {
    const now = 500_000;
    expect(
      evaluateOrderEligibility({
        order: makeOrder(),
        vehicleTier: 'Go Deluxe',
        declinedAt: now - 20_000,
        now,
      }),
    ).toMatchObject({
      eligible: false,
      reason: 'filtered_by_decline_cooldown',
      cooldownMsRemaining: ORDER_DECLINE_COOLDOWN_MS - 20_000,
    });
  });
});

describe('order discovery polling', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('continues polling independently after a subscription error', () => {
    const fetchOrders = jest.fn();
    const subscriptionError = new Error('subscription disconnected');
    expect(subscriptionError).toBeInstanceOf(Error);

    const stop = startOrderDiscoveryPolling({ fetchOrders, intervalMs: 5000 });
    jest.advanceTimersByTime(15_000);
    expect(fetchOrders).toHaveBeenCalledTimes(3);

    stop();
    jest.advanceTimersByTime(5000);
    expect(fetchOrders).toHaveBeenCalledTimes(3);
  });
});
