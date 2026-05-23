import { create } from 'zustand';
import { DriverAccount, Car } from '../types';

interface DriverState {
  driverAccount: DriverAccount | null;
  setDriverAccount: (account: DriverAccount | null) => void;
  /** El vehículo vinculado a este conductor */
  car: Car | null;
  setCar: (car: Car | null) => void;
  /** URL firmada de la foto de perfil (caché en sesión) */
  photoUrl: string | null;
  setPhotoUrl: (url: string | null) => void;
  /** Última ubicación conocida (estilo Uber/DiDi) */
  lastLocation: { latitude: number; longitude: number } | null;
  setLastLocation: (loc: { latitude: number; longitude: number } | null) => void;
  /** ID del Car del conductor en AppSync — necesario para historial y analítica */
  carId: string | null;
  setCarId: (id: string | null) => void;
}

export const useDriverStore = create<DriverState>((set) => ({
  driverAccount: null,
  setDriverAccount: (account) => set({ driverAccount: account }),
  car: null,
  setCar: (car) => set({ car, carId: car?.id ?? null }),
  photoUrl: null,
  setPhotoUrl: (url) => set({ photoUrl: url }),
  lastLocation: null,
  setLastLocation: (loc) => set({ lastLocation: loc }),
  carId: null,
  setCarId: (id) => set({ carId: id }),
}));
