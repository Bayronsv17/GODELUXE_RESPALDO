/**
 * useRefreshStore — Zustand store para coordinar refreshes entre pantallas.
 * Usado cuando submitProviderFeedback se completa para actualizar hooks en todo el árbol.
 */
import { create } from 'zustand';

interface RefreshStore {
  refreshToken: number;
  triggerRefresh: () => void;
}

export const useRefreshStore = create<RefreshStore>((set) => ({
  refreshToken: 0,
  triggerRefresh: () => set((state) => ({ refreshToken: state.refreshToken + 1 })),
}));
