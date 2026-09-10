import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

const LEGACY_OFFLINE_QUEUE_STORAGE_KEY = '@godeluxe_offline_queue';

interface OfflineQueueState {
  isConnected: boolean;

  initStore: () => Promise<void>;
  setConnected: (connected: boolean) => void;
}

export const useOfflineQueueStore = create<OfflineQueueState>((set) => ({
  isConnected: true,

  initStore: async () => {
    try {
      // Versions anteriores persistian mutaciones UPDATE_ORDER/UPDATE_CAR.
      // Never replay them: the REST backend is now the only trip authority.
      await AsyncStorage.removeItem(LEGACY_OFFLINE_QUEUE_STORAGE_KEY);
    } catch {
      void 0;
    }

    NetInfo.addEventListener(state => {
      const connected = !!state.isConnected && !!state.isInternetReachable;
      set({ isConnected: connected });
    });
  },

  setConnected: (connected) => {
    set({ isConnected: connected });
  },
}));
