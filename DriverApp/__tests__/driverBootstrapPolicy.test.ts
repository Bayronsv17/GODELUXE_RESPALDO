import { resolveDriverBootstrapAccount } from '../src/hooks/driverBootstrapPolicy';
import type { DriverAccount } from '../src/types';

const approved = {
  id: 'provider-1',
  userId: 'driver-1',
  username: 'Driver One',
  email: 'driver@example.test',
  status: 'APPROVED',
  vehicleTier: 'Go Select',
} as DriverAccount;

describe('driver bootstrap authorization policy', () => {
  it('never grants APPROVED capabilities from the encrypted cache alone', () => {
    const decision = resolveDriverBootstrapAccount(approved, { completed: false, account: null });

    expect(decision.account?.status).toBe('PENDING_APPROVAL');
    expect(decision.mayProvisionVehicle).toBe(false);
    expect(decision.requiresRemoteRetry).toBe(true);
  });

  it('uses a completed remote revocation instead of a stale approved cache', () => {
    const rejected = { ...approved, status: 'REJECTED' } as DriverAccount;
    const decision = resolveDriverBootstrapAccount(approved, { completed: true, account: rejected });

    expect(decision.account).toBe(rejected);
    expect(decision.mayProvisionVehicle).toBe(false);
    expect(decision.requiresRemoteRetry).toBe(false);
  });

  it('provisions only after the remote Provider confirms approval', () => {
    const decision = resolveDriverBootstrapAccount(null, { completed: true, account: approved });

    expect(decision.account).toBe(approved);
    expect(decision.mayProvisionVehicle).toBe(true);
    expect(decision.requiresRemoteRetry).toBe(false);
  });

  it('does not classify a failed remote lookup as a new driver', () => {
    const decision = resolveDriverBootstrapAccount(null, { completed: false, account: null });

    expect(decision.account).toBeNull();
    expect(decision.mayProvisionVehicle).toBe(false);
    expect(decision.requiresRemoteRetry).toBe(true);
  });

  it('allows onboarding only after a completed lookup confirms no provider', () => {
    const decision = resolveDriverBootstrapAccount(null, { completed: true, account: null });

    expect(decision.account).toBeNull();
    expect(decision.mayProvisionVehicle).toBe(false);
    expect(decision.requiresRemoteRetry).toBe(false);
  });
});
