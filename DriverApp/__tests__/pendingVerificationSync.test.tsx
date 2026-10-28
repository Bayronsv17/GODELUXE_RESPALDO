import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState } from 'react-native';
import { usePendingVerification } from '../src/hooks/usePendingVerification';
import { fetchFullProviderAccount } from '../src/services/providerOnboardingService';
import { useAuthStore } from '../src/store/useAuthStore';
import { useDriverStore } from '../src/store/useDriverStore';
import type { DriverAccount } from '../src/types';
import { saveSecureData } from '../src/utils/secureStorage';

jest.mock('../src/services/providerOnboardingService', () => ({
  fetchFullProviderAccount: jest.fn(),
}));
jest.mock('../src/utils/secureStorage', () => ({
  saveSecureData: jest.fn(async () => undefined),
}));

const pending = {
  userId: 'driver-1',
  status: 'PENDING_APPROVAL',
  firstName: 'Ana',
} as DriverAccount;

const fetchAccount = jest.mocked(fetchFullProviderAccount);
const saveAccount = jest.mocked(saveSecureData);

function Harness() {
  usePendingVerification();
  return null;
}

describe('pending driver approval sync', () => {
  let tree: renderer.ReactTestRenderer | undefined;
  let onAppStateChange: ((state: 'active' | 'background') => void) | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      onAppStateChange = listener as typeof onAppStateChange;
      return { remove: jest.fn() } as any;
    });
    useAuthStore.setState({
      authUser: { userId: 'driver-1', email: 'ana@example.test', username: 'Ana' },
    });
    useDriverStore.setState({ driverAccount: pending });
    fetchAccount.mockResolvedValue(pending);
  });

  afterEach(() => {
    act(() => tree?.unmount());
    tree = undefined;
    onAppStateChange = undefined;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('opens the approved account on the next check without restarting the app', async () => {
    await act(async () => { tree = renderer.create(<Harness />); });
    expect(fetchAccount).toHaveBeenCalledTimes(1);
    fetchAccount.mockResolvedValueOnce({ ...pending, status: 'APPROVED' });

    await act(async () => { jest.advanceTimersByTime(10_000); });

    expect(useDriverStore.getState().driverAccount?.status).toBe('APPROVED');
    expect(saveAccount).toHaveBeenCalledWith(
      '@godeluxe_driver_account:driver-1',
      expect.stringContaining('"status":"APPROVED"'),
    );
    await act(async () => { jest.advanceTimersByTime(30_000); });
    expect(fetchAccount).toHaveBeenCalledTimes(2);
  });

  it('checks immediately on return to the foreground and skips background polls', async () => {
    await act(async () => { tree = renderer.create(<Harness />); });
    act(() => onAppStateChange?.('background'));
    await act(async () => { jest.advanceTimersByTime(30_000); });
    expect(fetchAccount).toHaveBeenCalledTimes(1);

    fetchAccount.mockResolvedValueOnce({ ...pending, status: 'REJECTED' });
    await act(async () => { onAppStateChange?.('active'); });

    expect(fetchAccount).toHaveBeenCalledTimes(2);
    expect(useDriverStore.getState().driverAccount?.status).toBe('REJECTED');
  });

  it('ignores a late approval response after the pending screen closes', async () => {
    let resolveAccount!: (account: DriverAccount) => void;
    fetchAccount.mockReturnValueOnce(new Promise(resolve => { resolveAccount = resolve; }));
    await act(async () => { tree = renderer.create(<Harness />); });
    act(() => tree?.unmount());
    tree = undefined;

    await act(async () => { resolveAccount({ ...pending, status: 'APPROVED' }); });

    expect(useDriverStore.getState().driverAccount?.status).toBe('PENDING_APPROVAL');
    expect(saveAccount).not.toHaveBeenCalled();
  });
});
