import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Order, DriverStatus } from '../types';
import { useAuthStore } from './useAuthStore';
import { isOrderInDeclineCooldown } from '../utils/orderDiscovery';

const EARNINGS_KEY = '@godeluxe_daily_earnings';
const EARNINGS_DATE_KEY = '@godeluxe_earnings_date';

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

/** Persiste las ganancias de la sesión actual (día actual) por usuario. */
export async function persistDailyEarnings(userId: string, total: number): Promise<void> {
  const now = new Date();
  const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  try {
    await AsyncStorage.multiSet([
      [`${EARNINGS_KEY}:${userId}`, String(total)],
      [`${EARNINGS_DATE_KEY}:${userId}`, today],
    ]);
  } catch { /* ignorar errores de IO */ }
}

/** Restaura las ganancias si corresponden al día de hoy; de lo contrario retorna 0. */
export async function restoreDailyEarnings(userId: string): Promise<number> {
  const now = new Date();
  const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  try {
    const [[, savedTotal], [, savedDate]] = await AsyncStorage.multiGet([
      `${EARNINGS_KEY}:${userId}`,
      `${EARNINGS_DATE_KEY}:${userId}`,
    ]);
    if (savedDate === today && savedTotal !== null) {
      return parseFloat(savedTotal) || 0;
    }
  } catch { /* ignorar */ }
  return 0;
}

interface OrderState {
  driverStatus: DriverStatus;
  activeOrder: Order | null;
  ordersQueue: Order[];
  completedOrder: Order | null;
  /** ID del último viaje completado — para suscribirse al providerRating del pasajero */
  completedOrderId: string | null;
  totalEarnings: number;
  totalTrips: number;
  totalHours: number;
  isTogglingAvailability: boolean;
  /** UUID del viaje activo en RDS PostgreSQL (tabla trips) */
  restTripId: string | null;
  /** Caché global de órdenes históricas para no saturar AWS AppSync */
  allOrdersCache: Order[];
  lastOrdersFetchTime: number | null;

  setDriverStatus: (status: DriverStatus) => void;
  setActiveOrder: (order: Order | null) => void;
  setOrdersQueue: (orders: Order[]) => void;
  addOrderToQueue: (order: Order) => void;
  upsertOrderInQueue: (order: Order) => void;
  removeOrderFromQueue: (orderId: string) => void;
  setCompletedOrder: (order: Order | null | ((prev: Order | null) => Order | null)) => void;
  setCompletedOrderId: (id: string | null) => void;
  setTotalEarnings: (earnings: number | ((prev: number) => number), userId?: string) => void;
  setTotalTrips: (trips: number) => void;
  setTotalHours: (hours: number) => void;
  setIsTogglingAvailability: (isToggling: boolean) => void;
  /** Guarda el tripId de RDS al aceptar un viaje */
  setRestTripId: (tripId: string | null) => void;
  setAllOrdersCache: (orders: Order[]) => void;
  updateOrderInCache: (orderId: string, fields: Partial<Order>) => void;
  /** Mapa de ID de orden -> timestamp (ms) de cuando fue rechazada */
  declinedOrderTimestamps: Record<string, number>;
  declineOrder: (orderId: string, declinedAt?: number) => void;
  /** Fuerza el regreso al estado ONLINE limpiando todo */
  forceResetToOnline: () => void;
  /** SCRUM-140: Limpia todo el estado de órdenes al cerrar sesión */
  resetOrderState: () => void;
}
export const useOrderStore = create<OrderState>((set) => ({
  driverStatus: 'OFFLINE',
  activeOrder: null,
  ordersQueue: [],
  completedOrder: null,
  completedOrderId: null,
  totalEarnings: 0,
  totalTrips: 0,
  totalHours: 0,
  isTogglingAvailability: false,
  restTripId: null,
  allOrdersCache: [],
  lastOrdersFetchTime: null,
  declinedOrderTimestamps: {},

  setDriverStatus: (status) => set({ driverStatus: status }),
  setActiveOrder: (order) => set({ activeOrder: order }),
  setOrdersQueue: (orders) => set((state) => ({
    // Evaluate at commit time so stale polling/push responses cannot restore a
    // trip that was declined while their network request was in flight.
    ordersQueue: filterQueueAgainstCurrentCooldowns(
      orders,
      state.declinedOrderTimestamps,
    ),
  })),
  addOrderToQueue: (order) => set((state) => {
    const declinedAt = state.declinedOrderTimestamps[order.id];
    if (isOrderInDeclineCooldown(declinedAt)) {
      return state;
    }

    if (state.ordersQueue.some(o => o.id === order.id)) return state;

    return { ordersQueue: [...state.ordersQueue, order] };
  }),
  upsertOrderInQueue: (order) => set((state) => {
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
  forceResetToOnline: () => set({
    ordersQueue: [],
    activeOrder: null,
    driverStatus: 'ONLINE'
  }),
  setCompletedOrder: (order) => set((state) => ({
    completedOrder: typeof order === 'function' ? order(state.completedOrder) : order,
  })),
  setCompletedOrderId: (id) => set({ completedOrderId: id }),
  setTotalEarnings: (earnings, userId) => set((state) => {
    const next = typeof earnings === 'function' ? earnings(state.totalEarnings) : earnings;
    if (userId) void persistDailyEarnings(userId, next); // guardar con ID de usuario
    return { totalEarnings: next };
  }),
  setTotalTrips: (trips) => set({ totalTrips: trips }),
  setTotalHours: (hours) => set({ totalHours: hours }),
  setIsTogglingAvailability: (isToggling) => set({ isTogglingAvailability: isToggling }),
  setRestTripId: (tripId) => set({ restTripId: tripId }),
  setAllOrdersCache: (orders) => {
    const now = new Date();
    const completedToday = orders.filter(o => {
      if (o.status !== 'COMPLETED' || !o.createdAt) return false;
      const d = new Date(o.createdAt);
      return d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });
    const totalTrips = completedToday.length;
    const totalHours = Math.round(totalTrips * (25 / 60));
    const totalEarnings = completedToday.reduce((sum, o) => sum + (o.fareTotal ?? 0), 0);

    const userId = useAuthStore.getState().authUser?.userId;
    if (userId) void persistDailyEarnings(userId, totalEarnings);

    set({ allOrdersCache: orders, lastOrdersFetchTime: Date.now(), totalTrips, totalHours, totalEarnings });
  },
  updateOrderInCache: (orderId, fields) => set((state) => {
    const updatedCache = state.allOrdersCache.map(o => o.id === orderId ? { ...o, ...fields } : o);
    return { allOrdersCache: updatedCache };
  }),
  /** SCRUM-140: Limpieza completa al cerrar sesión */
  resetOrderState: () => set({
    driverStatus: 'OFFLINE',
    activeOrder: null,
    ordersQueue: [],
    completedOrder: null,
    completedOrderId: null,
    totalEarnings: 0,
    totalTrips: 0,
    totalHours: 0,
    isTogglingAvailability: false,
    restTripId: null,
    allOrdersCache: [],
    lastOrdersFetchTime: null,
    declinedOrderTimestamps: {},
  }),
}));
