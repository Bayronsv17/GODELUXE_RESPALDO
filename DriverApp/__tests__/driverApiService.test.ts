jest.mock('aws-amplify/auth', () => ({
  fetchAuthSession: jest.fn(),
}));

jest.mock('../src/config/appConfig', () => ({
  APP_CONFIG: {
    REST_API: {
      DRIVER_BASE_URL: 'https://driver.example.test',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_driver',
      TIMEOUT_MS: 1000,
    },
  },
}));

jest.mock('../src/services/driverSessionService', () => ({
  getDriverCommandSession: jest.fn(async () => ({
    sessionId: 'device-1',
    sessionToken: 'device-secret',
  })),
}));

import { fetchAuthSession } from 'aws-amplify/auth';
import {
  claimDriverTrip,
  completeDriverOnboarding,
  createDriverOnboardingLink,
  createDriverConnectSession,
  createDriverBackupSetupIntent,
  confirmDriverBackupSetupIntent,
  createDriverSOSAlert,
  DriverApiError,
  getActiveDriverTrip,
  getDriverPrivateProfile,
  getDriverWallet,
  listDriverMessages,
  listDriverOffers,
  provisionDriverCar,
  reportDriverPosition,
  setDriverAvailability,
  submitDriverPassengerFeedback,
  upsertDriverPrivateProfile,
} from '../src/services/driverApiService';

const mockedFetchAuthSession = jest.mocked(fetchAuthSession);

const response = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: jest.fn().mockResolvedValue(JSON.stringify(body)),
}) as unknown as Response;

const validOrder = {
  id: 'order-1',
  type: 'Go Select',
  status: 'PENDING',
  userId: 'passenger-1',
  originLatitude: 21.5,
  originLongitude: -104.9,
  destLatitude: 21.6,
  destLongitude: -104.8,
};

const claimedOrder = {
  ...validOrder,
  status: 'ACCEPTED',
  carId: 'car-1',
  updatedAt: '2026-09-02T00:00:00.000Z',
};

const validCar = {
  id: 'car-1',
  userId: 'driver-1',
  type: 'Go Select',
  isActive: true,
  orderID: 'order-1',
};

describe('driverApiService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedFetchAuthSession.mockResolvedValue({
      tokens: { accessToken: { toString: () => 'driver-jwt' } },
    } as any);
    global.fetch = jest.fn();
  });

  it.each([undefined, null, '', '   '])('submits stars without a comment accepted by the deployed API (%p)', async comment => {
    jest.mocked(global.fetch).mockResolvedValue(response({ orderId: 'order-1', rating: 4 }));
    await submitDriverPassengerFeedback({ orderId: 'order-1', rating: 4, comment, idempotencyKey: 'rating-1' });
    const [url, options] = jest.mocked(global.fetch).mock.calls[0];
    expect(url).toContain('/driver/trips/order-1/passenger-feedback');
    expect(JSON.parse(String(options?.body))).toEqual({
      sessionId: 'device-1', sessionToken: 'device-secret',
      command: { rating: 4, idempotencyKey: 'rating-1' },
    });
  });

  it('preserves a written comment and rejects an unconfirmed rating response', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({ orderId: 'order-1', rating: 5 }));
    await submitDriverPassengerFeedback({ orderId: 'order-1', rating: 5, comment: ' Buen pasajero ', idempotencyKey: 'rating-2' });
    expect(JSON.parse(String(jest.mocked(global.fetch).mock.calls[0][1]?.body)).command.comment).toBe('Buen pasajero');
    jest.mocked(global.fetch).mockResolvedValue(response({ orderId: 'another-order', rating: 5 }));
    await expect(submitDriverPassengerFeedback({ orderId: 'order-1', rating: 5, idempotencyKey: 'rating-3' })).rejects.toMatchObject({ code: 'INVALID_FEEDBACK_RESPONSE' });
  });

  it('requests a session-bound SetupIntent and rejects a mismatched client secret', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      setupIntentId: 'seti_backup', clientSecret: 'seti_backup_secret_123', customerId: 'cus_driver',
    }));
    await createDriverBackupSetupIntent({ consentAccepted: true, idempotencyKey: 'setup-1' });
    const [url, options] = jest.mocked(global.fetch).mock.calls[0];
    expect(url).toContain('/driver/wallet/backup-method/setup-intent');
    expect(JSON.parse(String(options?.body))).toEqual({
      sessionId: 'device-1', sessionToken: 'device-secret', command: { consentAccepted: true, idempotencyKey: 'setup-1' },
    });
    jest.mocked(global.fetch).mockResolvedValue(response({
      setupIntentId: 'seti_backup', clientSecret: 'seti_other_secret_123', customerId: 'cus_driver',
    }));
    await expect(createDriverBackupSetupIntent({ idempotencyKey: 'setup-2' })).rejects.toMatchObject({ code: 'INVALID_BACKUP_SETUP_INTENT_RESPONSE' });
  });

  it('sends only a SetupIntent ID for confirmation and returns masked card data', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      backupMethod: { status: 'ACTIVE', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2030, extra: 'discard' },
    }));
    const result = await confirmDriverBackupSetupIntent({ setupIntentId: 'seti_backup', idempotencyKey: 'confirm-1' });
    expect(JSON.parse(String(jest.mocked(global.fetch).mock.calls[0][1]?.body)).command).toEqual({
      setupIntentId: 'seti_backup', idempotencyKey: 'confirm-1',
    });
    expect(result).toEqual({ backupMethod: { status: 'ACTIVE', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2030 } });
  });

  it.each(['pm_backup', 'seti_backup_secret_123'])('rejects a non-ID confirmation before sending it: %s', async setupIntentId => {
    await expect(confirmDriverBackupSetupIntent({ setupIntentId, idempotencyKey: 'confirm-1' })).rejects.toMatchObject({ code: 'INVALID_BACKUP_SETUP_INTENT_ID' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it.each([{}, { status: 'NOT_CONFIGURED' }, { status: 'ACTIVE', brand: 'visa', last4: '4242424242424242' }])('does not accept incomplete backup confirmation: %j', async backupMethod => {
    jest.mocked(global.fetch).mockResolvedValue(response({ backupMethod }));
    await expect(confirmDriverBackupSetupIntent({ setupIntentId: 'seti_backup', idempotencyKey: 'confirm-1' })).rejects.toMatchObject({ code: 'INVALID_BACKUP_CONFIRM_RESPONSE' });
  });

  it('lists offers with the driver JWT and location filters', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({ items: [validOrder], nextToken: null }));

    const result = await listDriverOffers({
      carId: 'car-1',
      vehicleTier: 'Go Select',
      latitude: 21.5,
      longitude: -104.9,
    });

    expect(result.items).toHaveLength(1);
    const [url, options] = jest.mocked(global.fetch).mock.calls[0];
    expect(String(url)).toContain('/driver/offers?');
    expect(String(url)).toContain('carId=car-1');
    expect(String(url)).toContain('vehicleTier=Go+Select');
    expect((options?.headers as Record<string, string>).Authorization).toBe('Bearer driver-jwt');
  });

  it('uses an idempotent server command to claim a trip', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      orderId: 'order-1',
      carId: 'car-1',
      status: 'ACCEPTED',
      updatedAt: '2026-09-02T00:00:00.000Z',
      order: claimedOrder,
      car: validCar,
    }));

    await claimDriverTrip({ orderId: 'order-1', carId: 'car-1', idempotencyKey: 'claim-1' });

    const [, options] = jest.mocked(global.fetch).mock.calls[0];
    expect(options?.method).toBe('POST');
    expect(JSON.parse(String(options?.body))).toEqual({
      sessionId: 'device-1',
      sessionToken: 'device-secret',
      command: { carId: 'car-1', idempotencyKey: 'claim-1' },
    });
  });

  it('provisions the canonical Car through the authenticated backend', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      car: { ...validCar, id: 'driver-1', orderID: null, isActive: false },
      carId: 'driver-1',
      created: true,
      updatedAt: '2026-09-02T00:00:00.000Z',
    }));
    await provisionDriverCar({
      vehicleTier: 'Go Select',
      idempotencyKey: 'car-provision:driver-1',
    });
    const [url, options] = jest.mocked(global.fetch).mock.calls[0];
    expect(String(url)).toContain('/driver/car');
    expect(options?.method).toBe('PUT');
    expect(JSON.parse(String(options?.body))).toEqual({
      sessionId: 'device-1',
      sessionToken: 'device-secret',
      command: {
        vehicleTier: 'Go Select',
        idempotencyKey: 'car-provision:driver-1',
      },
    });
  });

  it('completes shared onboarding through the authenticated backend', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      providerId: 'driver-1', userId: 'driver-1', status: 'PENDING_APPROVAL',
      updatedAt: '2026-09-02T00:00:00.000Z',
    }));
    await completeDriverOnboarding({
      email: 'driver@example.com',
      idempotencyKey: 'driver-onboarding:driver-1',
    });
    const [url, options] = jest.mocked(global.fetch).mock.calls[0];
    expect(String(url)).toContain('/driver/onboarding');
    const body = JSON.parse(String(options?.body));
    expect(body.command).toEqual({
      email: 'driver@example.com',
      idempotencyKey: 'driver-onboarding:driver-1',
    });
  });

  it('rejects active-trip and availability snapshots for another vehicle', async () => {
    jest.mocked(global.fetch).mockResolvedValueOnce(response({
      order: null,
      car: { ...validCar, id: 'car-other', orderID: null },
    }));
    await expect(getActiveDriverTrip('car-1')).rejects.toMatchObject({
      code: 'INVALID_ACTIVE_TRIP_RESPONSE',
    });

    jest.mocked(global.fetch).mockResolvedValueOnce(response({
      car: { ...validCar, id: 'car-other', orderID: null },
    }));
    await expect(setDriverAvailability({
      carId: 'car-1',
      isAvailable: false,
      idempotencyKey: 'availability-1',
    })).rejects.toMatchObject({ code: 'INVALID_AVAILABILITY_RESPONSE' });
  });

  it('rejects a successful trip command without canonical order and car snapshots', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      orderId: 'order-1',
      carId: 'car-1',
      status: 'ACCEPTED',
      updatedAt: '2026-09-02T00:00:00.000Z',
    }));

    await expect(claimDriverTrip({
      orderId: 'order-1', carId: 'car-1', idempotencyKey: 'claim-1',
    })).rejects.toMatchObject({ code: 'INVALID_TRIP_MUTATION_RESPONSE' });
  });

  it('preserves the structured backend error code and message', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      error: { code: 'ORDER_NOT_PENDING', message: 'Trip offer is no longer available' },
    }, 409));

    await expect(claimDriverTrip({
      orderId: 'order-1', carId: 'car-1', idempotencyKey: 'claim-1',
    })).rejects.toMatchObject({
      code: 'ORDER_NOT_PENDING',
      message: 'Trip offer is no longer available',
      status: 409,
    });
  });

  it('rejects location success responses without an explicit outbox projection state', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      car: { id: 'car-1', userId: 'driver-1', type: 'Go Select', isActive: true },
    }));

    await expect(reportDriverPosition({
      carId: 'car-1',
      position: { latitude: 21.5, longitude: -104.9 },
      idempotencyKey: 'location-1',
    })).rejects.toMatchObject({ code: 'INVALID_LOCATION_RESPONSE' });
  });

  it('rejects a location replay for a different vehicle', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      car: { id: 'car-old', userId: 'driver-1', type: 'Go Select', isActive: true },
      nearbyProjection: 'SYNCED',
    }));

    await expect(reportDriverPosition({
      carId: 'car-current',
      position: { latitude: 21.5, longitude: -104.9 },
      idempotencyKey: 'location-2',
    })).rejects.toMatchObject({ code: 'INVALID_LOCATION_RESPONSE' });
  });

  it('serializes GPS timestamps as ISO-8601 for the backend contract', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      car: { id: 'car-1', userId: 'driver-1', type: 'Go Select', isActive: true },
      nearbyProjection: 'PENDING',
    }));
    await reportDriverPosition({
      carId: 'car-1',
      position: { latitude: 21.5, longitude: -104.9, timestamp: 1_800_000_000_000 },
      idempotencyKey: 'location-1',
    });
    const body = JSON.parse(String(jest.mocked(global.fetch).mock.calls[0][1]?.body));
    expect(body.command.timestamp).toBe(new Date(1_800_000_000_000).toISOString());
  });

  it('sends SOS through the authenticated backend without client-selected identity fields', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      alertId: 'sos:driver-1:sos-1',
      status: 'PENDING',
      createdAt: '2026-09-03T12:00:00.000Z',
      carId: 'car-1',
      orderId: 'order-1',
    }, 201));

    await expect(createDriverSOSAlert({
      carId: 'car-1',
      orderId: 'order-1',
      position: { latitude: 21.5, longitude: -104.9 },
      idempotencyKey: 'sos-1',
    })).resolves.toMatchObject({ alertId: 'sos:driver-1:sos-1', status: 'PENDING' });

    const [url, options] = jest.mocked(global.fetch).mock.calls[0];
    expect(String(url)).toBe('https://driver.example.test/driver/emergency/sos');
    expect(options?.method).toBe('POST');
    expect(JSON.parse(String(options?.body))).toEqual({
      sessionId: 'device-1',
      sessionToken: 'device-secret',
      command: {
        carId: 'car-1',
        orderId: 'order-1',
        latitude: 21.5,
        longitude: -104.9,
        idempotencyKey: 'sos-1',
      },
    });
    expect(String(options?.body)).not.toMatch(/driverUserId|driverName|providerId|userId/);
  });

  it('rejects an SOS acknowledgement that is not bound to the requested Car', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      alertId: 'sos:driver-1:sos-1', status: 'PENDING', createdAt: '2026-09-03T12:00:00.000Z',
      carId: 'other-car', orderId: null,
    }, 201));

    await expect(createDriverSOSAlert({ carId: 'car-1', idempotencyKey: 'sos-1' }))
      .rejects.toMatchObject({ code: 'INVALID_SOS_RESPONSE' });
  });

  it('uses hosted HTTPS callbacks for Stripe onboarding', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      url: 'https://connect.stripe.test/link',
      expiresAt: '2027-01-15T08:00:00.000Z',
    }));
    await createDriverOnboardingLink({ idempotencyKey: 'onboarding-1' });
    const body = JSON.parse(String(jest.mocked(global.fetch).mock.calls[0][1]?.body));
    expect(body.command.returnUrl).toBe('https://driver.example.test/driver/wallet/redirect?status=success');
    expect(body.command.refreshUrl).toBe('https://driver.example.test/driver/wallet/redirect?status=refresh');
  });

  it('requests a short-lived embedded Connect session without exposing an onboarding URL', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      clientSecret: 'ek_test_embedded_session_secret_123',
      accountId: 'acct_test',
      expiresAt: '2027-01-15T08:00:00.000Z',
    }));
    const result = await createDriverConnectSession({ idempotencyKey: 'connect-session-1' });
    expect(result.accountId).toBe('acct_test');
    expect(result.clientSecret).toContain('ek_test_');
    const [url, options] = jest.mocked(global.fetch).mock.calls[0];
    expect(String(url)).toBe('https://driver.example.test/driver/wallet/connect-session');
    expect(JSON.parse(String(options?.body)).command).toEqual({ idempotencyKey: 'connect-session-1' });
  });

  it('preserves safe backend diagnostics when Stripe rejects account creation', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      error: {
        code: 'STRIPE_ACCOUNT_CREATION_FAILED',
        message: 'Stripe did not create the connected account',
        requestId: 'request-123',
        details: { stripeCode: 'connect_profile_not_submitted' },
      },
    }, 503));

    await expect(createDriverOnboardingLink({ idempotencyKey: 'onboarding-1' }))
      .rejects.toMatchObject({
        code: 'STRIPE_ACCOUNT_CREATION_FAILED',
        requestId: 'request-123',
        details: { stripeCode: 'connect_profile_not_submitted' },
      });
  });

  it('refreshes Stripe only when the wallet surface requests it explicitly', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      availableCents: 0,
      pendingCents: 0,
      cashCommissionDueCents: 0,
      currency: 'MXN',
      isBlocked: false,
      account: { status: 'NOT_CONNECTED', chargesEnabled: false, payoutsEnabled: false },
    }));
    await getDriverWallet();
    expect(String(jest.mocked(global.fetch).mock.calls[0][0])).toBe('https://driver.example.test/driver/wallet');

    jest.mocked(global.fetch).mockClear();
    await getDriverWallet({ refreshStripe: true });
    expect(String(jest.mocked(global.fetch).mock.calls[0][0])).toBe('https://driver.example.test/driver/wallet?refreshStripe=true');
  });

  it('accepts a negative internal balance used to recover post-payout reversals', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      availableCents: -1,
      pendingCents: 0,
      cashCommissionDueCents: 0,
      currency: 'MXN',
      isBlocked: false,
      account: { status: 'NOT_CONNECTED', chargesEnabled: false, payoutsEnabled: false },
    }));

    await expect(getDriverWallet()).resolves.toMatchObject({ availableCents: -1, currency: 'MXN' });
  });

  it('rejects non-MXN wallet money at the API boundary', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      availableCents: 0,
      pendingCents: 0,
      cashCommissionDueCents: 0,
      currency: 'USD',
      isBlocked: false,
      account: { status: 'NOT_CONNECTED', chargesEnabled: false, payoutsEnabled: false },
    }));

    await expect(getDriverWallet()).rejects.toMatchObject({ code: 'INVALID_WALLET_RESPONSE' });
  });

  it('does not call the API without an authenticated session', async () => {
    mockedFetchAuthSession.mockResolvedValue({ tokens: undefined } as any);

    await expect(claimDriverTrip({
      orderId: 'order-1',
      carId: 'car-1',
      idempotencyKey: 'claim-1',
    })).rejects.toEqual(expect.objectContaining<Partial<DriverApiError>>({
      code: 'DRIVER_SESSION_REQUIRED',
      status: 401,
    }));
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('rejects a message page containing another trip channel', async () => {
    jest.mocked(global.fetch).mockResolvedValue(response({
      items: [{
        id: 'm-1', orderId: 'other-order', senderId: 'passenger-1', senderRole: 'PASSENGER',
        content: 'cipher', iv: 'iv', createdAt: '2026-01-01T00:00:00.000Z',
      }],
      nextToken: null,
    }));
    await expect(listDriverMessages({ orderId: 'order-1' }))
      .rejects.toMatchObject({ code: 'INVALID_CHAT_HISTORY_RESPONSE' });
  });

  it('round-trips the authenticated private profile without sending userId in the body', async () => {
    const profile = {
      userId: 'driver-1', phone: '+521234567890', firstName: 'Ada', lastName: 'Lovelace',
      city: 'Tepic', curp: 'LOAA000101HDFABC09', vehicleBrand: 'Tesla', vehicleModel: 'Model 3',
      vehicleYear: '2024', vehiclePlate: 'ABC1234', vehicleTier: 'Go Deluxe' as const,
      licenseNumberText: 'LIC12345', autoColor: 'Negro', createdAt: '2026-01-01T00:00:00.000Z',
      documents: {
        profilePhotoUri: 'protected/identity/providers/driver-1/profile.jpg',
        licensePhotoUri: 'private/identity/providers/driver-1/license.jpg',
        inePhotoUri: 'private/identity/providers/driver-1/ine.jpg',
        circulationCardPhotoUri: 'private/identity/providers/driver-1/circulation.jpg',
      },
    };
    jest.mocked(global.fetch).mockResolvedValueOnce(response({ profile }));
    await expect(getDriverPrivateProfile()).resolves.toEqual(profile);

    jest.mocked(global.fetch).mockResolvedValueOnce(response({ profile }));
    await expect(upsertDriverPrivateProfile({ profile, idempotencyKey: 'profile-1' })).resolves.toEqual(profile);
    const body = JSON.parse(String(jest.mocked(global.fetch).mock.calls[1][1]?.body));
    expect(body.userId).toBeUndefined();
    expect(body.updatedAt).toBeUndefined();
    expect(body.idempotencyKey).toBe('profile-1');
  });
});
