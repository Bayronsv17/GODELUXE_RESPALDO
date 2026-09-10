import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { getDriverWallet } from '../src/services/driverApiService';
import { useDriverHomeMetrics } from '../src/hooks/useDriverHomeMetrics';
import { useOrderStore } from '../src/store/useOrderStore';

jest.mock('../src/services/driverApiService', () => ({
  getDriverWallet: jest.fn(),
}));

const mockWallet = jest.mocked(getDriverWallet);

describe('useDriverHomeMetrics', () => {
  let tree: renderer.ReactTestRenderer | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    useOrderStore.setState({ availableBalance: null, pendingBalance: null, financiallyBlocked: null });
    mockWallet.mockResolvedValue({
      availableCents: 12_650,
      pendingCents: 50_000,
      cashCommissionDueCents: 0,
      currency: 'MXN',
      isBlocked: false,
      account: null,
    });
  });

  afterEach(() => {
    act(() => tree?.unmount());
    tree = undefined;
  });

  it('shows only the available balance confirmed by the REST wallet', async () => {
    const TestComponent = () => {
      useDriverHomeMetrics('car-1');
      return null;
    };

    await act(async () => {
      tree = renderer.create(<TestComponent />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockWallet).toHaveBeenCalledTimes(1);
    expect(mockWallet).toHaveBeenCalledWith({ refreshStripe: true });
    expect(useOrderStore.getState()).toMatchObject({
      availableBalance: 126.5,
      pendingBalance: 500,
      financiallyBlocked: false,
    });
  });

  it('preserves pending cash fees in the home summary and clears failures instead of inventing zero', async () => {
    mockWallet.mockResolvedValueOnce({ availableCents: 0, pendingCents: 0, cashCommissionDueCents: 1116, currency: 'MXN', isBlocked: false, account: null });
    const Harness = ({ token }: { token: string }) => { useDriverHomeMetrics('car-1', token); return null; };
    await act(async () => { tree = renderer.create(<Harness token="first" />); });
    expect(useOrderStore.getState().homeWalletSummary?.cashCommissionDueCents).toBe(1116);
    mockWallet.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { tree!.update(<Harness token="second" />); });
    expect(useOrderStore.getState().homeWalletSummary).toBeNull();
    expect(useOrderStore.getState().availableBalance).toBeNull();
  });

  it('ignores the wallet response from the previous vehicle context', async () => {
    let finishOld!: (value: Awaited<ReturnType<typeof getDriverWallet>>) => void;
    mockWallet.mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }));
    const Harness = ({ carId }: { carId: string }) => { useDriverHomeMetrics(carId); return null; };
    await act(async () => { tree = renderer.create(<Harness carId="old" />); });
    await act(async () => { tree!.update(<Harness carId="current" />); });
    await act(async () => { finishOld({ availableCents: 0, pendingCents: 0, cashCommissionDueCents: 0, currency: 'MXN', isBlocked: false, account: null }); });
    expect(useOrderStore.getState().availableBalance).toBe(126.5);
  });
});
