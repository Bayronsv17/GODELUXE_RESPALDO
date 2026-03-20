/**
 * useLocationStore — Estado global de geolocalización (Zustand).
 *
 * architecture.md: Servicios aislados. Estado global separado de UI y hooks.
 *
 * Propósito:
 *  - Persiste userLocation entre desmontajes de HomeScreen (ej. navegación
 *    a DestinationSearch y vuelta al Home).
 *  - Elimina el parpadeo negro y el spinner "Obteniendo ubicación..." al regresar,
 *    porque el hook lee del store primero antes de disparar el GPS.
 *
 * NOTA: No se usa `persist` middleware intencionalmente — la ubicación es efímera
 * por sesión. Si el usuario cierra la app, se obtiene una ubicación fresca.
 */
import { create } from 'zustand';

/**
 * @typedef {{ latitude: number, longitude: number, latitudeDelta: number, longitudeDelta: number }} Region
 *
 * @typedef {{
 *   userLocation: Region | null,
 *   setUserLocation: (location: Region) => void,
 *   clearUserLocation: () => void,
 * }} LocationStore
 */

/** @type {import('zustand').UseBoundStore<import('zustand').StoreApi<LocationStore>>} */
export const useLocationStore = create((set) => ({
  userLocation: null,

  /**
   * Guarda la ubicación resuelta por el GPS.
   * @param {Region} location
   */
  setUserLocation: (location) => set({ userLocation: location }),

  /**
   * Limpia la ubicación (solo para logout o reset explícito).
   */
  clearUserLocation: () => set({ userLocation: null }),
}));
