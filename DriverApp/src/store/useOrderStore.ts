import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Order, DriverStatus } from '../types';

const EARNINGS_KEY = '@godeluxe_daily_earnings';
const EARNINGS_DATE_KEY = '@godeluxe_earnings_date';

/** Persiste las ganancias de la sesión actual (día actual). */
export async function persistDailyEarnings(total: number): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  try {
    await AsyncStorage.multiSet([
      [EARNINGS_KEY, String(total)],
      [EARNINGS_DATE_KEY, today],
    ]);
  } catch { /* ignorar errores de IO */ }
}

/** Restaura las ganancias si corresponden al día de hoy; de lo contrario retorna 0. */
export async function restoreDailyEarnings(): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const [[, savedTotal], [, savedDate]] = await AsyncStorage.multiGet([
      EARNINGS_KEY,
      EARNINGS_DATE_KEY,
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
  totalEarnings: number;
  isTogglingAvailability: boolean;
  /** UUID del viaje activo en RDS PostgreSQL (tabla trips) */
  restTripId: string | null;

  setDriverStatus: (status: DriverStatus) => void;
  setActiveOrder: (order: Order | null) => void;
  setOrdersQueue: (orders: Order[]) => void;
  addOrderToQueue: (order: Order) => void;
  removeOrderFromQueue: (orderId: string) => void;
  setCompletedOrder: (order: Order | null) => void;
  setTotalEarnings: (earnings: number | ((prev: number) => number)) => void;
  setIsTogglingAvailability: (isToggling: boolean) => void;
  /** Guarda el tripId de RDS al aceptar un viaje */
  setRestTripId: (tripId: string | null) => void;
  /** Mapa de ID de orden -> timestamp (ms) de cuando fue rechazada */
  declinedOrderTimestamps: Record<string, number>;
  declineOrder: (orderId: string) => void;
  /** SCRUM-140: Limpia todo el estado de órdenes al cerrar sesión */
  resetOrderState: () => void;
}

export const useOrderStore = create<OrderState>((set) => ({
  driverStatus: 'OFFLINE',
  activeOrder: null,
  ordersQueue: [],
  completedOrder: null,
  totalEarnings: 0,
  isTogglingAvailability: false,
  restTripId: null,
  declinedOrderTimestamps: {},

  setDriverStatus: (status) => set({ driverStatus: status }),
  setActiveOrder: (order) => set({ activeOrder: order }),
  setOrdersQueue: (orders) => set({ ordersQueue: orders }),
  addOrderToQueue: (order) => set((state) => {
    if (state.ordersQueue.some(o => o.id === order.id)) return state;
    
    // Si fue rechazada hace menos de 2 minutos (120,000 ms), ignorar
    const declinedAt = state.declinedOrderTimestamps[order.id];
    if (declinedAt && Date.now() - declinedAt < 120000) {
      return state;
    }
    
    return { ordersQueue: [...state.ordersQueue, order] };
  }),
  removeOrderFromQueue: (orderId) => set((state) => ({
    ordersQueue: state.ordersQueue.filter(o => o.id !== orderId)
  })),
  declineOrder: (orderId) => set((state) => ({
    declinedOrderTimestamps: {
      ...state.declinedOrderTimestamps,
      [orderId]: Date.now(),
    },
    ordersQueue: state.ordersQueue.filter(o => o.id !== orderId),
  })),
  setCompletedOrder: (order) => set({ completedOrder: order }),
  setTotalEarnings: (earnings) => set((state) => {
    const next = typeof earnings === 'function' ? earnings(state.totalEarnings) : earnings;
    void persistDailyEarnings(next); // guardar en AsyncStorage sin bloquear
    return { totalEarnings: next };
  }),
  setIsTogglingAvailability: (isToggling) => set({ isTogglingAvailability: isToggling }),
  setRestTripId: (tripId) => set({ restTripId: tripId }),
  /** SCRUM-140: Limpieza completa al cerrar sesión */
  resetOrderState: () => set({
    driverStatus: 'OFFLINE',
    activeOrder: null,
    ordersQueue: [],
    completedOrder: null,
    isTogglingAvailability: false,
    restTripId: null,
    declinedOrderTimestamps: {},
  }),
}));
