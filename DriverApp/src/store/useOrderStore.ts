import { create } from 'zustand';
import { Order, DriverStatus } from '../types';

interface OrderState {
  driverStatus: DriverStatus;
  activeOrder: Order | null;
  ordersQueue: Order[];
  completedOrder: Order | null;
  totalEarnings: number;
  isTogglingAvailability: boolean;
  
  setDriverStatus: (status: DriverStatus) => void;
  setActiveOrder: (order: Order | null) => void;
  setOrdersQueue: (orders: Order[]) => void;
  addOrderToQueue: (order: Order) => void;
  removeOrderFromQueue: (orderId: string) => void;
  setCompletedOrder: (order: Order | null) => void;
  setTotalEarnings: (earnings: number | ((prev: number) => number)) => void;
  setIsTogglingAvailability: (isToggling: boolean) => void;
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

  setDriverStatus: (status) => set({ driverStatus: status }),
  setActiveOrder: (order) => set({ activeOrder: order }),
  setOrdersQueue: (orders) => set({ ordersQueue: orders }),
  addOrderToQueue: (order) => set((state) => {
    if (state.ordersQueue.some(o => o.id === order.id)) return state;
    return { ordersQueue: [...state.ordersQueue, order] };
  }),
  removeOrderFromQueue: (orderId) => set((state) => ({
    ordersQueue: state.ordersQueue.filter(o => o.id !== orderId)
  })),
  setCompletedOrder: (order) => set({ completedOrder: order }),
  setTotalEarnings: (earnings) => set((state) => ({
    totalEarnings: typeof earnings === 'function' ? earnings(state.totalEarnings) : earnings
  })),
  setIsTogglingAvailability: (isToggling) => set({ isTogglingAvailability: isToggling }),
  /** SCRUM-140: Limpieza completa al cerrar sesión */
  resetOrderState: () => set({
    driverStatus: 'OFFLINE',
    activeOrder: null,
    ordersQueue: [],
    completedOrder: null,
    isTogglingAvailability: false,
  }),
}));
