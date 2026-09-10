describe('Provider FCM token persistence', () => {
  let mockClientGraphql: jest.Mock;
  let mockAuthClientGraphql: jest.Mock;
  let mockHasProviderDocumentsNeedingUpload: jest.Mock;
  let mockUploadProviderDocumentsIfNeeded: jest.Mock;
  let mockUpdateSessionFcmToken: jest.Mock;
  let fetchProviderFcmToken: (userId: string) => Promise<string | null>;
  let updateProviderFcmToken: (userId: string, fcmToken: string) => Promise<any>;
  let submitProviderOnboarding: (sessionUser: any, account: any) => Promise<any>;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();

    mockClientGraphql = jest.fn().mockResolvedValue({
      data: {
        providersByUserId: {
          items: [
            {
              id: 'provider-1',
              userId: 'driver-user-1',
              fcmToken: 'old-token',
            },
          ],
        },
      },
    });
    mockAuthClientGraphql = jest.fn().mockResolvedValue({
      data: {
        updateProvider: {
          id: 'provider-1',
          userId: 'driver-user-1',
          fcmToken: 'new-token',
        },
      },
    });

    jest.doMock('../src/services/amplifyConfig', () => ({
      client: { graphql: mockClientGraphql },
      authClient: { graphql: mockAuthClientGraphql },
    }));
    mockUpdateSessionFcmToken = jest.fn(async () => undefined);
    jest.doMock('../src/services/driverSessionService', () => ({
      updateActiveSessionFcmToken: mockUpdateSessionFcmToken,
      clearDriverSessionFcmToken: jest.fn(async () => undefined),
    }));
    jest.doMock('../src/services/pushNotificationService', () => ({
      getCachedFCMToken: jest.fn(async () => 'old-token'),
    }));
    mockHasProviderDocumentsNeedingUpload = jest.fn(() => false);
    mockUploadProviderDocumentsIfNeeded = jest.fn(async (_sessionUser, account) => account);

    jest.doMock('../src/services/documentUploadService', () => ({
      hasProviderDocumentsNeedingUpload: mockHasProviderDocumentsNeedingUpload,
      uploadProviderDocumentsIfNeeded: mockUploadProviderDocumentsIfNeeded,
    }));
    jest.doMock('../src/services/driverApiService', () => ({
      completeDriverOnboarding: jest.fn(async () => ({
        providerId: 'driver-user-1',
        userId: 'driver-user-1',
        status: 'PENDING_APPROVAL',
        updatedAt: '2026-07-06T00:00:01.000Z',
      })),
      getDriverPrivateProfile: jest.fn(async () => null),
    }));

    const service = require('../src/services/providerOnboardingService');
    fetchProviderFcmToken = service.fetchProviderFcmToken;
    updateProviderFcmToken = service.updateProviderFcmToken;
    submitProviderOnboarding = service.submitProviderOnboarding;
  });

  it('updates the internal driver session instead of Provider fields', async () => {
    const result = await updateProviderFcmToken('driver-user-1', 'new-token');

    expect(mockUpdateSessionFcmToken).toHaveBeenCalledWith('new-token');
    expect(mockClientGraphql).not.toHaveBeenCalled();
    expect(mockAuthClientGraphql).not.toHaveBeenCalled();
    expect(result).toEqual({
      success: true,
      providerId: 'driver-user-1',
      confirmedToken: 'new-token',
    });
  });

  it('can read the Provider token for diagnostics', async () => {
    await expect(fetchProviderFcmToken('driver-user-1')).resolves.toBe('old-token');
  });

  it('does not upload documents again when onboarding receives stored document paths', async () => {
    await submitProviderOnboarding(
      { userId: 'driver-user-1', email: 'driver@example.com', username: 'Driver' },
      {
        userId: 'driver-user-1',
        firstName: 'Ada',
        lastName: 'Lovelace',
        phone: '+521234567890',
        city: 'CDMX',
        curp: 'LOAA000101HDFABC09',
        vehicleBrand: 'Tesla',
        vehicleModel: 'Model 3',
        vehicleYear: '2024',
        vehiclePlate: 'ABC1234',
        vehicleTier: 'Go Deluxe',
        licenseNumberText: 'LIC12345',
        autoColor: 'Black',
        earningsMultiplier: 1.3,
        serviceType: 'AUTO',
        createdAt: '2026-07-06T00:00:00.000Z',
        status: 'PENDING_APPROVAL',
        documents: {
          profilePhotoUri: 'protected/providers/driver-user-1/profile-1.jpg',
          licensePhotoUri: 'protected/providers/driver-user-1/license-1.jpg',
          inePhotoUri: 'protected/providers/driver-user-1/ine-1.jpg',
          circulationCardPhotoUri: 'protected/providers/driver-user-1/circulation-1.jpg',
        },
      },
    );

    expect(mockHasProviderDocumentsNeedingUpload).toHaveBeenCalled();
    expect(mockUploadProviderDocumentsIfNeeded).not.toHaveBeenCalled();
    expect(mockAuthClientGraphql).not.toHaveBeenCalled();
  });
});
