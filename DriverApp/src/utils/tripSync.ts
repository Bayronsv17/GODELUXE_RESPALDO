import type { Car, Order } from '../types';

export const ACTIVE_TRIP_STATUSES: ReadonlySet<NonNullable<Order['status']>> = new Set([
  'ACCEPTED',
  'ARRIVED',
  'IN_PROGRESS',
]);

export const shouldCommitOrderDiscoveryResult = ({
  requestGeneration,
  currentGeneration,
  acceptanceInProgress,
  activeOrder,
}: {
  requestGeneration: number;
  currentGeneration: number;
  acceptanceInProgress: boolean;
  activeOrder: Order | null;
}) => (
  requestGeneration === currentGeneration &&
  !acceptanceInProgress &&
  !activeOrder
);

export const getOrphanedActiveTripOrders = (
  orders: readonly Order[],
  canonicalOrderId: string,
): Order[] => orders.filter(
  order => order.id !== canonicalOrderId && Boolean(order.status && ACTIVE_TRIP_STATUSES.has(order.status)),
);

export type TripSnapshotAssessment =
  | { kind: 'valid'; order: Order; car: Car }
  | { kind: 'terminal'; reason: 'order_cancelled' | 'order_completed'; order: Order; car: Car | null }
  | {
      kind: 'invalid';
      reason:
        | 'missing_order'
        | 'missing_car'
        | 'order_id_mismatch'
        | 'order_not_active'
        | 'order_car_mismatch'
        | 'car_id_mismatch'
        | 'car_inactive'
        | 'car_pointer_mismatch';
      order: Order | null;
      car: Car | null;
    };

export const assessActiveTripSnapshot = ({
  activeOrderId,
  expectedCarId,
  order,
  car,
}: {
  activeOrderId: string;
  expectedCarId: string;
  order: Order | null;
  car: Car | null;
}): TripSnapshotAssessment => {
  if (!order) return { kind: 'invalid', reason: 'missing_order', order, car };
  if (order.id !== activeOrderId) return { kind: 'invalid', reason: 'order_id_mismatch', order, car };
  if (order.status === 'CANCELLED') return { kind: 'terminal', reason: 'order_cancelled', order, car };
  if (order.status === 'COMPLETED') return { kind: 'terminal', reason: 'order_completed', order, car };
  if (!order.status || !ACTIVE_TRIP_STATUSES.has(order.status)) {
    return { kind: 'invalid', reason: 'order_not_active', order, car };
  }
  if (order.carId !== expectedCarId) {
    return { kind: 'invalid', reason: 'order_car_mismatch', order, car };
  }
  if (!car) return { kind: 'invalid', reason: 'missing_car', order, car };
  if (car.id !== expectedCarId) return { kind: 'invalid', reason: 'car_id_mismatch', order, car };
  if (!car.isActive) return { kind: 'invalid', reason: 'car_inactive', order, car };
  if (car.orderID !== activeOrderId) {
    return { kind: 'invalid', reason: 'car_pointer_mismatch', order, car };
  }
  return { kind: 'valid', order, car };
};
