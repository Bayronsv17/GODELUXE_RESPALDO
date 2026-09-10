import { create } from 'zustand';
import { Order, DriverStatus, DriverWalletSummary } from '../types';
import { isOrderInDeclineCooldown } from '../utils/orderDiscovery';

const filterQueueAgainstCurrentCooldowns = (
  orders: Order[],
  declinedOrderTimestamps: Record<string, number>,
  now = Date.now(),
): Order[] => {
  const seen = new Set<string>();
  return orders.filter((order) => {
    if (seen.has(order.id)) return false;
    seen.add(order.id);
    return !isOrderInDeclineCooldown(declinedOrderTimestamps[order.id], now);
  });
};

interface OrderState {
  driverStatus: DriverStatus;
  activeOrder: Order | null;
  ordersQueue: Order[];
  completedOrder: Order | null;
  /** ID del último viaje completado — para suscribirse al providerRating del pasajero */
  completedOrderId: string | null;
  availableBalance: number | null;
  pendingBalance: number | null;
  financiallyBlocked: boolean | null;
  homeWalletSummary: DriverWalletSummary | null;
  setHomeWalletSummary: (summary: DriverWalletSummary | null) => void;
  isTogglingAvailability: boolean;
  /** UUID del viaje activo en RDS PostgreSQL (tabla trips) */
  restTripId: string | null;

  setDriverStatus: (status: DriverStatus) => void;
  setActiveOrder: (order: Order | null) => void;
  setOrdersQueue: (orders: Order[]) => void;
  addOrderToQueue: (order: Order) => void;
  upsertOrderInQueue: (order: Order) => void;
  removeOrderFromQueue: (orderId: string) => void;
  setCompletedOrder: (order: Order | null | ((prev: Order | null) => Order | null)) => void;
  setCompletedOrderId: (id: string | null) => void;
  setAvailableBalance: (balance: number | null) => void;
  setPendingBalance: (balance: number | null) => void;
  setFinanciallyBlocked: (blocked: boolean | null) => void;
  setIsTogglingAvailability: (isToggling: boolean) => void;
  /** Guarda el tripId de RDS al aceptar un viaje */
  setRestTripId: (tripId: string | null) => void;
  /** Mapa de ID de orden -> timestamp (ms) de cuando fue rechazada */
  declinedOrderTimestamps: Record<string, number>;
  declineOrder: (orderId: string, declinedAt?: number) => void;
  /** SCRUM-140: Limpia todo el estado de órdenes al cerrar sesión */
  resetOrderState: () => void;
}
export const useOrderStore = create<OrderState>((set) => ({
  driverStatus: 'OFFLINE',
  activeOrder: null,
  ordersQueue: [],
  completedOrder: null,
  completedOrderId: null,
  availableBalance: null,
  pendingBalance: null,
  financiallyBlocked: null,
  homeWalletSummary: null,
  setHomeWalletSummary: (summary) => set({
    homeWalletSummary: summary,
    availableBalance: summary ? summary.availableCents / 100 : null,
    pendingBalance: summary ? summary.pendingCents / 100 : null,
    financiallyBlocked: summary?.isBlocked ?? null,
  }),
  isTogglingAvailability: false,
  restTripId: null,
  declinedOrderTimestamps: {},

  setDriverStatus: (status) => set({ driverStatus: status }),
  setActiveOrder: (order) => set({ activeOrder: order }),
  setOrdersQueue: (orders) => set((state) => ({
    // Evaluate at commit time so stale polling/push responses cannot restore a
    // request after it was declined or after another request became active.
    ordersQueue: state.activeOrder
      ? []
      : filterQueueAgainstCurrentCooldowns(
          orders,
          state.declinedOrderTimestamps,
        ),
  })),
  addOrderToQueue: (order) => set((state) => {
    if (state.activeOrder) return state;
    const declinedAt = state.declinedOrderTimestamps[order.id];
    if (isOrderInDeclineCooldown(declinedAt)) {
      return state;
    }

    if (state.ordersQueue.some(o => o.id === order.id)) return state;

    return { ordersQueue: [...state.ordersQueue, order] };
  }),
  upsertOrderInQueue: (order) => set((state) => {
    if (state.activeOrder) return state;
    const declinedAt = state.declinedOrderTimestamps[order.id];
    if (isOrderInDeclineCooldown(declinedAt)) {
      return state;
    }

    const existingIndex = state.ordersQueue.findIndex(o => o.id === order.id);
    if (existingIndex === -1) {
      return { ordersQueue: [...state.ordersQueue, order] };
    }

    const nextQueue = [...state.ordersQueue];
    nextQueue[existingIndex] = { ...nextQueue[existingIndex], ...order };
    return { ordersQueue: nextQueue };
  }),
  removeOrderFromQueue: (orderId) => set((state) => ({
    ordersQueue: state.ordersQueue.filter(o => o.id !== orderId)
  })),
  declineOrder: (orderId, declinedAt = Date.now()) => set((state) => ({
    declinedOrderTimestamps: {
      ...state.declinedOrderTimestamps,
      [orderId]: declinedAt,
    },
    ordersQueue: state.ordersQueue.filter(o => o.id !== orderId),
  })),
  setCompletedOrder: (order) => set((state) => ({
    completedOrder: typeof order === 'function' ? order(state.completedOrder) : order,
  })),
  setCompletedOrderId: (id) => set({ completedOrderId: id }),
  setAvailableBalance: (balance) => set({ availableBalance: balance }),
  setPendingBalance: (balance) => set({ pendingBalance: balance }),
  setFinanciallyBlocked: (blocked) => set({ financiallyBlocked: blocked }),
  setIsTogglingAvailability: (isToggling) => set({ isTogglingAvailability: isToggling }),
  setRestTripId: (tripId) => set({ restTripId: tripId }),
  /** SCRUM-140: Limpieza completa al cerrar sesión */
  resetOrderState: () => set({
    driverStatus: 'OFFLINE',
    activeOrder: null,
    ordersQueue: [],
    completedOrder: null,
    completedOrderId: null,
    availableBalance: null,
    pendingBalance: null,
    financiallyBlocked: null,
    homeWalletSummary: null,
    isTogglingAvailability: false,
    restTripId: null,
    declinedOrderTimestamps: {},
  }),
}));
