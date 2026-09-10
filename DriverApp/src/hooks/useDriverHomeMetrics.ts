import { useEffect } from 'react';
import { AppState } from 'react-native';
import { getDriverWallet } from '../services/driverApiService';
import { useOrderStore } from '../store/useOrderStore';

const HOME_METRICS_REFRESH_MS = 30_000;

export const useDriverHomeMetrics = (
  carId?: string | null,
  refreshToken?: string | null,
) => {
  useEffect(() => {
    useOrderStore.getState().setHomeWalletSummary(null);
    if (!carId) return;
    let cancelled = false;
    let requestId = 0;

    const refresh = async () => {
      const currentRequest = ++requestId;
      const walletResult = await Promise.allSettled([getDriverWallet({ refreshStripe: true })]);
      if (cancelled || currentRequest !== requestId) return;

      const store = useOrderStore.getState();
      if (walletResult[0].status === 'fulfilled') {
        store.setHomeWalletSummary(walletResult[0].value);
      } else {
        store.setHomeWalletSummary(null);
      }
    };

    void refresh();
    const interval = setInterval(() => void refresh(), HOME_METRICS_REFRESH_MS);
    const appStateSubscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    return () => {
      cancelled = true;
      clearInterval(interval);
      appStateSubscription.remove();
    };
  }, [carId, refreshToken]);
};
