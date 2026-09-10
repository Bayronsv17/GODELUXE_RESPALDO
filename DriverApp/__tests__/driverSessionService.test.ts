describe('driverSessionService', () => {
  let memory: Record<string, string>;
  let mockFetch: jest.Mock;
  let claimDriverSession: typeof import('../src/services/driverSessionService').claimDriverSession;
  let releaseDriverSession: typeof import('../src/services/driverSessionService').releaseDriverSession;
  let updateActiveSessionFcmToken: typeof import('../src/services/driverSessionService').updateActiveSessionFcmToken;
  let isDriverSessionReplaced: typeof import('../src/services/driverSessionService').isDriverSessionReplaced;

  beforeEach(() => {
    jest.resetModules();
    memory = {};
    mockFetch = jest.fn();
    global.fetch = mockFetch as any;

    jest.doMock('../src/config/appConfig', () => ({
      APP_CONFIG: {
        REST_API: {
          DRIVER_BASE_URL: 'https://driver.test',
          MAIN_BASE_URL: 'https://api.test',
          PAYMENTS_API_URL: 'https://payments.test',
        },
      },
    }));

    jest.doMock('../src/services/authService', () => ({
      getAuthBearerToken: jest.fn(async () => 'jwt-token'),
    }));

    jest.doMock('../src/utils/secureStorage', () => ({
      saveSecureData: jest.fn(async (key: string, value: string) => {
        memory[key] = value;
      }),
      getSecureData: jest.fn(async (key: string) => memory[key] ?? null),
      removeSecureData: jest.fn(async (key: string) => {
        delete memory[key];
      }),
    }));

    const service = require('../src/services/driverSessionService');
    claimDriverSession = service.claimDriverSession;
    releaseDriverSession = service.releaseDriverSession;
    updateActiveSessionFcmToken = service.updateActiveSessionFcmToken;
    isDriverSessionReplaced = service.isDriverSessionReplaced;
  });

  const mockJsonResponse = (status: number, body: any) => {
    mockFetch.mockResolvedValueOnce({
      ok: status >= 200 && status < 300,
      status,
      text: jest.fn(async () => JSON.stringify(body)),
    });
  };

  it('claims a backend driver session after login', async () => {
    mockJsonResponse(200, { ok: true, code: 'SESSION_CLAIMED' });

    await claimDriverSession();

    expect(mockFetch).toHaveBeenCalledWith(
      'https://driver.test/driver/session/claim',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer jwt-token' }),
      }),
    );
    expect(Object.keys(memory)).toEqual(expect.arrayContaining([
      '@godeluxe_driver_session_id',
      '@godeluxe_driver_session_token',
    ]));
  });

  it('identifies when a newer device replaced this session', async () => {
    mockJsonResponse(401, { ok: false, code: 'SESSION_REPLACED', error: 'La sesion fue iniciada en otro dispositivo' });

    try {
      await claimDriverSession();
      throw new Error('Expected claimDriverSession to throw');
    } catch (error) {
      expect(error).toMatchObject({ code: 'SESSION_REPLACED' });
      expect(isDriverSessionReplaced(error)).toBe(true);
    }
  });

  it('updates FCM token through the active session endpoint', async () => {
    memory['@godeluxe_driver_session_id'] = 'session-id';
    memory['@godeluxe_driver_session_token'] = 'session-token';
    mockJsonResponse(200, { ok: true, code: 'FCM_TOKEN_UPDATED' });

    await updateActiveSessionFcmToken('fcm-token');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://driver.test/driver/session/fcm-token',
      expect.objectContaining({
        body: JSON.stringify({
          sessionId: 'session-id',
          sessionToken: 'session-token',
          fcmToken: 'fcm-token',
        }),
      }),
    );
  });

  it('releases the backend session and clears local keys', async () => {
    memory['@godeluxe_driver_session_id'] = 'session-id';
    memory['@godeluxe_driver_session_token'] = 'session-token';
    mockJsonResponse(200, { ok: true, code: 'SESSION_RELEASED' });

    await releaseDriverSession('car-1');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://driver.test/driver/session/release',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          sessionId: 'session-id',
          sessionToken: 'session-token',
          carId: 'car-1',
        }),
      }),
    );
    expect(memory).toEqual({});
  });

  it('keeps local session credentials when canonical release fails so it can retry', async () => {
    memory['@godeluxe_driver_session_id'] = 'session-id';
    memory['@godeluxe_driver_session_token'] = 'session-token';
    mockJsonResponse(409, {
      error: { code: 'ACTIVE_TRIP_EXISTS', message: 'Driver session cannot close during an active trip' },
    });

    await expect(releaseDriverSession('car-1')).rejects.toMatchObject({
      code: 'ACTIVE_TRIP_EXISTS',
    });
    expect(memory).toEqual({
      '@godeluxe_driver_session_id': 'session-id',
      '@godeluxe_driver_session_token': 'session-token',
    });
  });
});
