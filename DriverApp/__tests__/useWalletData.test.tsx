import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useWalletData } from '../src/hooks/useWalletData';
import {
  fetchStripeAccount,
  fetchStripeTransactions,
  fetchWalletBalance,
  fetchWalletTripsPage,
} from '../src/services/walletService';
import { getAuthBearerToken } from '../src/services/authService';
import i18n from '../src/i18n';

jest.mock('../src/services/authService', () => ({
  getAuthBearerToken: jest.fn(),
}));

jest.mock('../src/services/amplifyDataService', () => ({
  fetchCompletedOrdersPage: jest.fn(),
}));

jest.mock('../src/services/walletService', () => {
  const actual = jest.requireActual('../src/services/walletService');
  return {
    ...actual,
    fetchStripeAccount: jest.fn(),
    fetchStripeTransactions: jest.fn(),
    fetchWalletBalance: jest.fn(),
    fetchWalletTripsPage: jest.fn(),
    subscribeToPayoutUpdates: jest.fn(() => jest.fn()),
    subscribeToProviderStripeUpdates: jest.fn(() => jest.fn()),
  };
});

const bearerToken = 'header.eyJzdWIiOiJkcml2ZXItMSJ9.signature';
const setAllOrdersCache = jest.fn();

function Harness({ onValue }: { onValue: (value: ReturnType<typeof useWalletData>) => void }) {
  const value = useWalletData({
    driverToken: 'driver-1',
    resolvedCarId: 'car-1',
    setAllOrdersCache,
  });
  onValue(value);
  return null;
}

const flush = async () => {
  await ReactTestRenderer.act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('useWalletData progressive loading', () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
  let latest!: ReturnType<typeof useWalletData>;

  beforeEach(async () => {
    await i18n.changeLanguage('es');
    await AsyncStorage.clear();
    jest.clearAllMocks();
    (getAuthBearerToken as jest.Mock).mockResolvedValue(bearerToken);
    (fetchWalletBalance as jest.Mock).mockResolvedValue({
      available: 0,
      pending: 0,
      currency: 'MXN',
      lastUpdated: '2026-07-15T00:00:00.000Z',
      saldoTarjetaCents: 0,
      comisionEfectivoPendienteCents: 0,
      balanceGeneralCents: 0,
      isBlocked: false,
    });
    (fetchStripeAccount as jest.Mock).mockResolvedValue({
      status: 'ACTIVE',
      accountId: 'acct_1',
      chargesEnabled: true,
      payoutsEnabled: true,
    });
    (fetchWalletTripsPage as jest.Mock).mockResolvedValue({
      items: [], nextToken: null, hasMore: false,
    });
    (fetchStripeTransactions as jest.Mock).mockResolvedValue({
      items: [], nextToken: null, hasMore: false,
    });
  });

  afterEach(() => {
    if (renderer) ReactTestRenderer.act(() => renderer?.unmount());
  });

  it('loads trips first and defers payout history until its tab opens', async () => {
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<Harness onValue={value => { latest = value; }} />);
    });
    await flush();
    await flush();

    expect(fetchWalletBalance).toHaveBeenCalledTimes(1);
    expect(fetchStripeAccount).toHaveBeenCalledTimes(1);
    expect(fetchWalletTripsPage).toHaveBeenCalledTimes(1);
    expect(fetchWalletTripsPage).toHaveBeenCalledWith(
      bearerToken,
      expect.objectContaining({ fromDate: undefined }),
    );
    expect(fetchStripeTransactions).not.toHaveBeenCalled();

    ReactTestRenderer.act(() => latest.setActiveTab('PAYOUTS'));
    await flush();

    expect(fetchStripeTransactions).toHaveBeenCalledTimes(1);
    expect(latest.activeTab).toBe('PAYOUTS');
  });
});
