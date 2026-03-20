import { create } from 'zustand';
import { DriverAccount } from '../types';

interface DriverState {
  driverAccount: DriverAccount | null;
  setDriverAccount: (account: DriverAccount | null) => void;
}

export const useDriverStore = create<DriverState>((set) => ({
  driverAccount: null,
  setDriverAccount: (account) => set({ driverAccount: account }),
}));
