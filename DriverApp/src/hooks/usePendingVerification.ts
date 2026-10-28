import { useEffect } from 'react';
import { AppState } from 'react-native';
import { fetchFullProviderAccount } from '../services/providerOnboardingService';
import { useAuthStore } from '../store/useAuthStore';
import { useDriverStore } from '../store/useDriverStore';
import { saveSecureData } from '../utils/secureStorage';

const DRIVER_ACCOUNT_STORAGE_KEY = '@godeluxe_driver_account';
const APPROVAL_CHECK_INTERVAL_MS = 10_000;

export const usePendingVerification = () => {
  const authUser = useAuthStore(state => state.authUser);
  const accountStatus = useDriverStore(state => state.driverAccount?.status);
  const setDriverAccount = useDriverStore(state => state.setDriverAccount);

  useEffect(() => {
    if (!authUser?.userId || accountStatus !== 'PENDING_APPROVAL') return;

    const userId = authUser.userId;
    const email = authUser.email;
    let stopped = false;
    let inFlight = false;
    let active = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';

    const syncApprovalStatus = async () => {
      if (stopped || !active || inFlight) return;
      inFlight = true;
      try {
        // Admin review writes Provider directly to DynamoDB, so an AppSync
        // subscription alone cannot observe every approval.
        const updated = await fetchFullProviderAccount(userId, email);
        const current = useDriverStore.getState().driverAccount;
        if (stopped || !updated || updated.userId !== userId ||
            useAuthStore.getState().authUser?.userId !== userId ||
            current?.userId !== userId || current.status !== 'PENDING_APPROVAL' ||
            updated.status === current.status) return;

        setDriverAccount(updated);
        await saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${userId}`, JSON.stringify(updated));
      } catch {
        // A temporary request or storage failure can retry on the next check.
      } finally {
        inFlight = false;
      }
    };

    syncApprovalStatus();
    const interval = setInterval(syncApprovalStatus, APPROVAL_CHECK_INTERVAL_MS);
    const appStateSubscription = AppState.addEventListener('change', state => {
      active = state === 'active';
      if (active) syncApprovalStatus();
    });

    return () => {
      stopped = true;
      clearInterval(interval);
      appStateSubscription.remove();
    };
  }, [authUser?.email, authUser?.userId, accountStatus, setDriverAccount]);
};
