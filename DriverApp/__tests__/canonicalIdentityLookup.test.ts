describe('canonical identity lookup pagination', () => {
  let mockGraphql: jest.Mock;
  let listUserCars: (userId: string) => Promise<any[]>;
  let fetchProviderStatus: (userId: string) => Promise<string | null>;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();

    mockGraphql = jest.fn();
    jest.doMock('../src/services/amplifyConfig', () => ({
      authClient: { graphql: mockGraphql },
    }));
    jest.doMock('../src/services/driverApiService', () => ({
      getDriverPrivateProfile: jest.fn(async () => null),
    }));
    jest.doMock('../src/services/documentUploadService', () => ({
      hasProviderDocumentsNeedingUpload: jest.fn(() => false),
      uploadProviderDocumentsIfNeeded: jest.fn(),
    }));
    jest.doMock('../src/services/driverSessionService', () => ({
      clearDriverSessionFcmToken: jest.fn(),
      updateActiveSessionFcmToken: jest.fn(),
    }));
    jest.doMock('../src/services/pushNotificationService', () => ({
      getCachedFCMToken: jest.fn(),
    }));

    ({ listUserCars } = require('../src/services/amplifyDataService'));
    ({ fetchProviderStatus } = require('../src/services/providerOnboardingService'));
  });

  it('continues filtered Car scans through empty pages instead of creating a duplicate', async () => {
    mockGraphql
      .mockResolvedValueOnce({ data: { getCar: null } })
      .mockResolvedValueOnce({ data: { listCars: { items: [], nextToken: 'next-car' } } })
      .mockResolvedValueOnce({
        data: {
          listCars: {
            items: [{ id: 'car-legacy', userId: 'driver-1', type: 'Go Deluxe', isActive: false }],
            nextToken: null,
          },
        },
      });

    await expect(listUserCars('driver-1')).resolves.toMatchObject([{ id: 'car-legacy' }]);
    expect(mockGraphql).toHaveBeenNthCalledWith(3, expect.objectContaining({
      variables: { userId: 'driver-1', limit: 100, nextToken: 'next-car' },
    }));
  });

  it('continues Provider scans through empty pages and detects the canonical profile', async () => {
    mockGraphql
      .mockResolvedValueOnce({ data: { getProvider: null } })
      .mockResolvedValueOnce({ data: { listProviders: { items: [], nextToken: 'next-provider' } } })
      .mockResolvedValueOnce({
        data: {
          listProviders: {
            items: [{ id: 'provider-legacy', userId: 'driver-1', status: 'APPROVED' }],
            nextToken: null,
          },
        },
      });

    await expect(fetchProviderStatus('driver-1')).resolves.toBe('APPROVED');
    expect(mockGraphql).toHaveBeenNthCalledWith(3, expect.objectContaining({
      variables: { userId: 'driver-1', nextToken: 'next-provider' },
    }));
  });

  it('fails closed on repeated cursors instead of silently treating lookup as empty', async () => {
    mockGraphql
      .mockResolvedValueOnce({ data: { getCar: null } })
      .mockResolvedValue({ data: { listCars: { items: [], nextToken: 'same' } } });

    await expect(listUserCars('driver-1')).rejects.toThrow('CAR_LOOKUP_CURSOR_REPEATED');
  });
});
