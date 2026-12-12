import { create } from 'zustand';

/**
 * useAuthStore — Estado global de autenticación (Zustand).
 *
 * architecture.prompt.md: Estado global en stores, nunca en componentes.
 * core.prompt.md: Sin `any`, tipado estricto.
 */

export interface AuthUser {
  userId: string;
  username: string;
  email: string;
  phoneNumber: string;
}

interface AuthState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setUser: (user: AuthUser) => void;
  clearUser: () => void;
  setLoading: (loading: boolean) => void;
  refreshUser: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: true, // arranca true hasta que se verifique la sesión

  setUser: (user) =>
    set({ user, isAuthenticated: true, isLoading: false }),

  clearUser: () =>
    set({ user: null, isAuthenticated: false, isLoading: false }),

  setLoading: (loading) => set({ isLoading: loading }),

  refreshUser: async () => {
    const { getAuthenticatedUserWithOptions } = await import('../services/authService');
    const refreshedUser = await getAuthenticatedUserWithOptions({ retries: 2, retryDelayMs: 300 });
    if (refreshedUser) {
      set({ user: refreshedUser, isAuthenticated: true, isLoading: false });
    }
  },
}));
