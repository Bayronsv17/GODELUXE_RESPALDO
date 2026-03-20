import { create } from 'zustand';
import { AuthSessionUser } from '../types';

interface AuthState {
  authUser: AuthSessionUser | null | undefined;
  isUnlocked: boolean;
  
  setAuthUser: (user: AuthSessionUser | null | undefined) => void;
  setIsUnlocked: (unlocked: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  authUser: undefined,
  isUnlocked: false,

  setAuthUser: (user) => set({ authUser: user }),
  setIsUnlocked: (unlocked) => set({ isUnlocked: unlocked }),
}));
