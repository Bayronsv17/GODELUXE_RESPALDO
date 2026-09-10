import { useCallback, useEffect } from 'react';
import { fetchFullProviderAccount, fetchProviderStatus } from '../services/providerOnboardingService';
import { useAuthStore } from '../store/useAuthStore';
import { useDriverStore } from '../store/useDriverStore';
import { saveSecureData } from '../utils/secureStorage';

const DRIVER_ACCOUNT_STORAGE_KEY = '@godeluxe_driver_account';

export const usePendingVerification = () => {
  const authUser = useAuthStore(state => state.authUser);
  const { driverAccount, setDriverAccount } = useDriverStore();

  const syncApprovalStatus = useCallback(async () => {
    if (!authUser?.userId || !driverAccount) return;

    try {
      const status = await fetchProviderStatus(authUser.userId);
      if (!status || status === driverAccount.status) return;

      const fullAccount = await fetchFullProviderAccount(authUser.userId, authUser.email);
      if (!fullAccount) return;

      setDriverAccount(fullAccount);
      await saveSecureData(
        `${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`,
        JSON.stringify(fullAccount),
      );
    } catch {
      // The provider subscription will reconcile this state when connectivity returns.
    }
  }, [authUser?.email, authUser?.userId, driverAccount, setDriverAccount]);

  useEffect(() => {
    syncApprovalStatus().catch(() => undefined);
  }, [syncApprovalStatus]);
};
