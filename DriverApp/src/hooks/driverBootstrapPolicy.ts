import type { DriverAccount } from '../types';

export interface DriverBootstrapDecision {
  account: DriverAccount | null;
  mayProvisionVehicle: boolean;
  requiresRemoteRetry: boolean;
}

/**
 * Cached profile data can paint a non-authoritative state, but only a
 * completed remote check may grant APPROVED capabilities or create a Car.
 */
export const resolveDriverBootstrapAccount = (
  cachedAccount: DriverAccount | null,
  remoteCheck: { completed: boolean; account: DriverAccount | null },
): DriverBootstrapDecision => {
  if (remoteCheck.completed) {
    return {
      account: remoteCheck.account,
      mayProvisionVehicle: remoteCheck.account?.status === 'APPROVED',
      requiresRemoteRetry: false,
    };
  }

  if (!cachedAccount) {
    return { account: null, mayProvisionVehicle: false, requiresRemoteRetry: true };
  }
  return {
    account: cachedAccount.status === 'APPROVED'
      ? { ...cachedAccount, status: 'PENDING_APPROVAL' }
      : cachedAccount,
    mayProvisionVehicle: false,
    requiresRemoteRetry: true,
  };
};
