import {
  isOrderCompatible,
  normalizeServiceType,
} from '../constants/driverConstants';
import { Order } from '../types';

export const ORDER_DECLINE_COOLDOWN_MS = 120_000;

export const getOrderDeclineCooldownRemaining = (
  declinedAt?: number,
  now = Date.now(),
): number => declinedAt == null
  ? 0
  : Math.max(0, ORDER_DECLINE_COOLDOWN_MS - (now - declinedAt));

export const isOrderInDeclineCooldown = (
  declinedAt?: number,
  now = Date.now(),
): boolean => getOrderDeclineCooldownRemaining(declinedAt, now) > 0;

export type OrderFilterReason =
  | 'not_pending'
  | 'has_carId'
  | 'unknown_service_type'
  | 'filtered_by_service'
  | 'filtered_by_decline_cooldown';

export interface OrderEligibilityResult {
  eligible: boolean;
  reason: OrderFilterReason | null;
  orderService: string | null;
  driverService: string | null;
  cooldownMsRemaining: number;
}

export const evaluateOrderEligibility = ({
  order,
  vehicleTier,
  declinedAt,
  now = Date.now(),
}: {
  order: Order;
  vehicleTier?: string | null;
  declinedAt?: number;
  now?: number;
}): OrderEligibilityResult => {
  const orderService = normalizeServiceType(order.type);
  const driverService = normalizeServiceType(vehicleTier);
  const cooldownMsRemaining = getOrderDeclineCooldownRemaining(declinedAt, now);

  if (order.status !== 'PENDING') {
    return {
      eligible: false,
      reason: 'not_pending',
      orderService,
      driverService,
      cooldownMsRemaining,
    };
  }
  if (order.carId) {
    return {
      eligible: false,
      reason: 'has_carId',
      orderService,
      driverService,
      cooldownMsRemaining,
    };
  }
  if (!orderService) {
    return {
      eligible: false,
      reason: 'unknown_service_type',
      orderService,
      driverService,
      cooldownMsRemaining,
    };
  }
  if (!vehicleTier || !isOrderCompatible(vehicleTier, order.type)) {
    return {
      eligible: false,
      reason: 'filtered_by_service',
      orderService,
      driverService,
      cooldownMsRemaining,
    };
  }
  if (cooldownMsRemaining > 0) {
    return {
      eligible: false,
      reason: 'filtered_by_decline_cooldown',
      orderService,
      driverService,
      cooldownMsRemaining,
    };
  }

  return {
    eligible: true,
    reason: null,
    orderService,
    driverService,
    cooldownMsRemaining: 0,
  };
};

export const startOrderDiscoveryPolling = ({
  fetchOrders,
  intervalMs,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}: {
  fetchOrders: () => void | Promise<void>;
  intervalMs: number;
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
}): (() => void) => {
  const interval = setIntervalFn(() => {
    fetchOrders();
  }, intervalMs);

  return () => clearIntervalFn(interval);
};
