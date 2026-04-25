import { APP_CONFIG } from '../config/appConfig';
import { Order } from '../types';

export const isSimulatedOrder = (orderId?: string | null): boolean =>
  Boolean(orderId && orderId.startsWith('simulated-'));

const SIMULATED_ORDER: Order = {
  id: 'simulated-trip-testing-123',
  status: 'PENDING',
  type: 'GoDeluxe',
  fareTotal: 150.0,
  passengerUsername: 'SimulatedPassenger',
  createdAt: new Date().toISOString(),
  originLat: 21.467586,
  originLng: -104.833489,
  destLat: 21.46822,
  destLng: -104.800601,
  preferences: ['quiet_ride', 'cold_ac'],
};

const SIMULATED_QUEUE = [SIMULATED_ORDER];

export const maybeInjectSimulatedOrder = (orders: Order[], hasDriverLocation: boolean): Order[] => {
  if (!APP_CONFIG.ORDERS.ALLOW_SIMULATED_ORDERS) {
    return orders;
  }

  if (orders.length > 0 || !hasDriverLocation) {
    return orders;
  }

  return SIMULATED_QUEUE;
};
