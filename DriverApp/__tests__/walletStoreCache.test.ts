import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  WALLET_CACHE_TTL_MS,
  clearWalletCacheSnapshot,
  getWalletCacheKey,
  isWalletCacheFresh,
  readWalletCacheSnapshot,
  writeWalletCacheSnapshot,
} from '../src/store/useWalletStore';

const mockSecureValues = new Map<string, string>();

jest.mock('../src/utils/secureStorage', () => ({
  getSecureData: jest.fn(async (key: string) => mockSecureValues.get(key) ?? null),
  saveSecureData: jest.fn(async (key: string, value: string) => {
    mockSecureValues.set(key, value);
  }),
  removeSecureData: jest.fn(async (key: string) => {
    mockSecureValues.delete(key);
  }),
}));

const baseSnapshot = {
  ownerId: 'driver-a',
  walletBalance: {
    available: 28336,
    pending: 0,
    currency: 'MXN',
    lastUpdated: '2026-07-02T12:00:00.000Z',
    saldoTarjetaCents: 28336,
    comisionEfectivoPendienteCents: 792,
    balanceGeneralCents: 28336,
    isBlocked: false,
    weekStart: null,
    lastMovementAt: null,
  },
  balanceFetchedAt: 1_000,
  stripeAccount: {
    status: 'ACTIVE' as const,
    accountId: 'acct_123',
    chargesEnabled: true,
    payoutsEnabled: true,
    bankLast4: '7897',
    bankName: 'STRIPE TEST',
  },
  historyByQuery: {
    'TRIPS:ALL': {
      items: [{
        id: 'trip-1',
        type: 'TRIP_EARNING' as const,
        status: 'COMPLETED' as const,
        amount: 15800,
        net: 13904,
        fee: 1896,
        description: 'Trip · Rey Nayarit',
        orderId: 'order-1',
        createdAt: '2026-07-01T23:36:00.000Z',
        paymentMethod: 'CARD' as const,
      }],
      nextToken: 'next-trip',
      bufferedItems: [],
      hasMore: true,
      fetchedAt: 1_000,
    },
  },
  activeTab: 'TRIPS' as const,
  dateFilter: 'ALL' as const,
  backupMethod: null,
  fetchedAt: 1_000,
  stripeFetchedAt: 1_000,
};

describe('wallet persistent cache', () => {
  beforeEach(async () => {
    await clearWalletCacheSnapshot('driver-a');
    await clearWalletCacheSnapshot('driver-b');
    jest.clearAllMocks();
    mockSecureValues.clear();
    await AsyncStorage.clear();
  });

  it('stores and reads resource and query data per driver', async () => {
    await writeWalletCacheSnapshot('driver-a', baseSnapshot);
    mockSecureValues.clear();
    const snapshot = await readWalletCacheSnapshot('driver-a');

    expect(snapshot?.ownerId).toBe('driver-a');
    expect(snapshot?.walletBalance?.balanceGeneralCents).toBe(28336);
    expect(snapshot?.balanceFetchedAt).toBe(1_000);
    expect(snapshot?.historyByQuery['TRIPS:ALL'].items).toHaveLength(1);
    await expect(readWalletCacheSnapshot('driver-b')).resolves.toBeNull();
  });

  it('ignores expired snapshots when a max age is provided', async () => {
    await writeWalletCacheSnapshot('driver-a', baseSnapshot);
    await expect(readWalletCacheSnapshot('driver-a', {
      maxAgeMs: WALLET_CACHE_TTL_MS,
      now: baseSnapshot.fetchedAt + WALLET_CACHE_TTL_MS + 1,
    })).resolves.toBeNull();
  });

  it('keeps fresh snapshots within the wallet TTL', async () => {
    await writeWalletCacheSnapshot('driver-a', baseSnapshot);
    const snapshot = await readWalletCacheSnapshot('driver-a', {
      maxAgeMs: WALLET_CACHE_TTL_MS,
      now: baseSnapshot.fetchedAt + WALLET_CACHE_TTL_MS - 1,
    });

    expect(snapshot?.ownerId).toBe('driver-a');
    expect(isWalletCacheFresh(snapshot!, baseSnapshot.fetchedAt + WALLET_CACHE_TTL_MS - 1)).toBe(true);
  });

  it('rejects legacy and incompatible cache payloads', async () => {
    await AsyncStorage.setItem(
      getWalletCacheKey('driver-a'),
      JSON.stringify({ ...baseSnapshot, ownerId: 'driver-a', version: 1 }),
    );
    await expect(readWalletCacheSnapshot('driver-a')).resolves.toBeNull();
  });

  it('clears a driver cache snapshot', async () => {
    await writeWalletCacheSnapshot('driver-a', baseSnapshot);
    await clearWalletCacheSnapshot('driver-a');
    await expect(readWalletCacheSnapshot('driver-a')).resolves.toBeNull();
  });
});
