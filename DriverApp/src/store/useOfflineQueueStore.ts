import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

const OFFLINE_QUEUE_STORAGE_KEY = '@godeluxe_offline_queue';

export type QueueItemType = 'UPDATE_ORDER' | 'UPDATE_CAR';

export interface QueueItem {
  id: string;
  type: QueueItemType;
  payload: any;
  condition?: any;
  createdAt: number;
}

interface OfflineQueueState {
  queue: QueueItem[];
  isProcessing: boolean;
  isConnected: boolean;
  
  initStore: () => Promise<void>;
  enqueue: (type: QueueItemType, payload: any, condition?: any) => Promise<void>;
  processQueue: () => Promise<void>;
  setConnected: (connected: boolean) => void;
}

export const useOfflineQueueStore = create<OfflineQueueState>((set, get) => ({
  queue: [],
  isProcessing: false,
  isConnected: true,

  initStore: async () => {
    try {
      const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
      if (raw) {
        set({ queue: JSON.parse(raw) });
      }
    } catch (e) {
      void 0;
    }

    // Subscribe to NetInfo changes
    NetInfo.addEventListener(state => {
      const connected = !!state.isConnected && !!state.isInternetReachable;
      const prevConnected = get().isConnected;
      set({ isConnected: connected });

      void 0;

      if (connected && !prevConnected) {
        void 0;
        void get().processQueue();
      }
    });
  },

  enqueue: async (type, payload, condition) => {
    const newItem: QueueItem = {
      id: `${type}_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`,
      type,
      payload,
      condition,
      createdAt: Date.now(),
    };

    const updatedQueue = [...get().queue, newItem];
    set({ queue: updatedQueue });
    
    try {
      await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(updatedQueue));
    } catch (e) {
      void 0;
    }

    void 0;

    if (get().isConnected) {
      void get().processQueue();
    }
  },

  processQueue: async () => {
    const { queue, isProcessing, isConnected } = get();
    if (isProcessing || queue.length === 0 || !isConnected) return;

    set({ isProcessing: true });
    void 0;

    const currentQueue = [...queue];
    const failedItems: QueueItem[] = [];

    // Dynamically import to resolve circular dependency
    const { updateOrderData, updateDriverCar } = await import('../services/amplifyDataService');

    for (const item of currentQueue) {
      if (!get().isConnected) {
        void 0;
        failedItems.push(item);
        continue;
      }

      try {
        if (item.type === 'UPDATE_ORDER') {
          void 0;
          await updateOrderData(item.payload, item.condition);
        } else if (item.type === 'UPDATE_CAR') {
          void 0;
          await updateDriverCar(item.payload);
        }
        void 0;
      } catch (error: any) {
        void 0;

        // Check if it is a transient network error
        const isNetworkError = 
          error.message?.includes('Network Error') ||
          error.message?.includes('Failed to fetch') ||
          error.message?.includes('network') ||
          error.name === 'TypeError';

        if (isNetworkError) {
          void 0;
          failedItems.push(item);
          // Stop processing sequence to preserve order of operations
          break;
        } else {
          void 0;
        }
      }
    }

    set({ queue: failedItems, isProcessing: false });

    try {
      await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(failedItems));
    } catch (e) {
      void 0;
    }

    void 0;
  },

  setConnected: (connected) => {
    set({ isConnected: connected });
  }
}));
