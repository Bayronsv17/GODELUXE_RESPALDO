import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermissionsAndroid, Platform } from 'react-native';
import { useOrderStore } from '../src/store/useOrderStore';

const mockGetToken = jest.fn();
const mockRequestPermission = jest.fn();
const mockOnMessage = jest.fn();
const mockOnNotificationOpenedApp = jest.fn();
const mockGetInitialNotification = jest.fn();
const mockSetBackgroundMessageHandler = jest.fn();
const mockOnTokenRefresh = jest.fn();
const mockGetOrder = jest.fn();

const mockCreateChannel = jest.fn();
const mockDisplayNotification = jest.fn();
const mockCancelNotification = jest.fn();
const mockOnForegroundEvent = jest.fn();
const mockGetInitialNotifeeNotification = jest.fn();

jest.mock('../src/services/amplifyDataService', () => ({
  getOrder: (...args: unknown[]) => mockGetOrder(...args),
}));

jest.mock('@react-native-firebase/messaging', () => ({
  __esModule: true,
  default: () => ({
    getToken: mockGetToken,
    requestPermission: mockRequestPermission,
    onMessage: mockOnMessage,
    onNotificationOpenedApp: mockOnNotificationOpenedApp,
    getInitialNotification: mockGetInitialNotification,
    setBackgroundMessageHandler: mockSetBackgroundMessageHandler,
    onTokenRefresh: mockOnTokenRefresh,
  }),
}));

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    createChannel: mockCreateChannel,
    displayNotification: mockDisplayNotification,
    cancelNotification: mockCancelNotification,
    onBackgroundEvent: jest.fn(),
    onForegroundEvent: mockOnForegroundEvent,
    getInitialNotification: mockGetInitialNotifeeNotification,
  },
  AndroidImportance: { HIGH: 'HIGH' },
  AndroidVisibility: { PUBLIC: 'PUBLIC' },
  EventType: { PRESS: 'PRESS', ACTION_PRESS: 'ACTION_PRESS' },
}));

import {
  consumePendingOrderPush,
  getPushDiagnostics,
  handleRemoteOrderPush,
  initializePushNotificationsDetailed,
  ORDERS_CHANNEL_ID,
  parseOrderPushEvent,
  storePendingOrderPush,
  registerNotificationOpenedHandler,
  registerOrderPushListener,
  setPushDriverService,
} from '../src/services/pushNotificationService';

const setAndroidVersion = (version: number) => {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
  Object.defineProperty(Platform, 'Version', { configurable: true, get: () => version });
};

describe('pushNotificationService Android permissions', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    await setPushDriverService('Go Deluxe');
    useOrderStore.setState({ ordersQueue: [], declinedOrderTimestamps: {} });
    setAndroidVersion(33);
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
    mockGetToken.mockResolvedValue('fcm-token-123');
    mockGetInitialNotification.mockResolvedValue(null);
    mockGetInitialNotifeeNotification.mockResolvedValue(null);
    mockCreateChannel.mockResolvedValue(ORDERS_CHANNEL_ID);
    mockOnForegroundEvent.mockReturnValue(jest.fn());
    mockGetOrder.mockResolvedValue(null);
  });

  it('requests POST_NOTIFICATIONS on Android 13+ before initializing FCM', async () => {
    (PermissionsAndroid.check as jest.Mock)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const result = await initializePushNotificationsDetailed();

    expect(PermissionsAndroid.check).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    expect(PermissionsAndroid.request).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    expect(mockGetToken).toHaveBeenCalled();
    expect(result).toMatchObject({
      success: true,
      token: 'fcm-token-123',
      permissionGranted: true,
    });
    await expect(AsyncStorage.getItem('@godeluxe_fcm_token')).resolves.toBe('fcm-token-123');
  });

  it('does not fetch an FCM token when Android notification permission is denied', async () => {
    (PermissionsAndroid.request as jest.Mock).mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);

    const result = await initializePushNotificationsDetailed();

    expect(mockGetToken).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(result.token).toBeNull();
    expect(result.reason).toBe('NOTIFICATION_PERMISSION_DENIED');
  });

  it('reports diagnostics including provider token mismatch', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    mockGetToken.mockResolvedValue('local-token');

    const diagnostics = await getPushDiagnostics('provider-token');

    expect(diagnostics.notificationPermission).toBe('granted');
    expect(diagnostics.fcmToken).toBe('local-token');
    expect(diagnostics.providerFcmToken).toBe('provider-token');
    expect(diagnostics.tokenMatchesProvider).toBe(false);
  });

  it('registers notification-open handlers for tapped push notifications', () => {
    const unsubscribe = jest.fn();
    mockOnNotificationOpenedApp.mockReturnValue(unsubscribe);

    const cleanup = registerNotificationOpenedHandler();

    expect(mockOnNotificationOpenedApp).toHaveBeenCalledWith(expect.any(Function));
    expect(mockGetInitialNotification).toHaveBeenCalled();

    cleanup();
    expect(unsubscribe).toHaveBeenCalled();
  });
});

describe('verified order push lifecycle', () => {
  const buildMessage = (overrides: Record<string, string> = {}) => {
    const createdAt = new Date(Date.now() - 1_000).toISOString();
    return {
      messageId: 'message-1',
      data: {
        type: 'NEW_ORDER',
        orderId: 'order-1',
        offerId: 'offer-initial-1',
        offerKind: 'INITIAL',
        orderType: 'Go Deluxe',
        createdAt,
        expiresAt: new Date(Date.parse(createdAt) + 60_000).toISOString(),
        ...overrides,
      },
    };
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    await setPushDriverService('Go Deluxe');
    useOrderStore.setState({ ordersQueue: [], declinedOrderTimestamps: {} });
    setAndroidVersion(33);
    mockCreateChannel.mockResolvedValue(ORDERS_CHANNEL_ID);
    mockOnForegroundEvent.mockReturnValue(jest.fn());
    mockGetInitialNotification.mockResolvedValue(null);
    mockGetInitialNotifeeNotification.mockResolvedValue(null);
  });

  it('marks a push without a valid 60-second window as expired', () => {
    const event = parseOrderPushEvent({
      type: 'NEW_ORDER',
      orderId: 'ea82ed11-ab9e-4828-bd41-31130a9cb8b8',
      orderType: 'Go Deluxe',
      createdAt: '2026-07-16T12:52:20.000Z',
      expiresAt: '2026-07-16T12:53:20.000Z',
    }, 'quit', null, Date.parse('2026-07-16T12:57:35.000Z'));

    expect(event).toMatchObject({
      orderId: 'ea82ed11-ab9e-4828-bd41-31130a9cb8b8',
      expired: true,
    });
  });

  it('does not display the regression order when it is already completed', async () => {
    mockGetOrder.mockResolvedValue({ createdAt: new Date().toISOString(),
      id: 'ea82ed11-ab9e-4828-bd41-31130a9cb8b8',
      type: 'Go Deluxe',
      status: 'COMPLETED',
      carId: 'car-1',
    });
    const message = buildMessage({ orderId: 'ea82ed11-ab9e-4828-bd41-31130a9cb8b8' });

    await expect(handleRemoteOrderPush(message, 'background')).resolves.toBe('cancelled');

    expect(mockDisplayNotification).not.toHaveBeenCalled();
    expect(mockCancelNotification).toHaveBeenCalledWith('order-ea82ed11-ab9e-4828-bd41-31130a9cb8b8');
  });

  it('displays a local notification only after exact-order validation', async () => {
    mockGetOrder.mockResolvedValue({ createdAt: new Date().toISOString(),
      id: 'order-1',
      type: 'Go Deluxe',
      status: 'PENDING',
      carId: null,
    });

    await expect(handleRemoteOrderPush(buildMessage(), 'background')).resolves.toBe('displayed');

    expect(mockDisplayNotification).toHaveBeenCalledWith(expect.objectContaining({
      id: 'order-order-1',
      data: expect.objectContaining({ orderId: 'order-1', type: 'NEW_ORDER' }),
    }));
  });

  it('publishes the request silently while in foreground', async () => {
    mockGetOrder.mockResolvedValue({ createdAt: new Date().toISOString(),
      id: 'order-1',
      type: 'Go Deluxe',
      status: 'PENDING',
      carId: null,
    });
    const listener = jest.fn();
    const unregister = registerOrderPushListener(listener);

    await expect(handleRemoteOrderPush(buildMessage(), 'foreground')).resolves.toBe('published');

    expect(mockDisplayNotification).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({
      orderId: 'order-1',
      source: 'foreground',
    }));
    unregister();
  });

  it('does not display a push for a service incompatible with the driver', async () => {
    await setPushDriverService('Go Taxi');
    mockGetOrder.mockResolvedValue({ createdAt: new Date().toISOString(),
      id: 'order-1',
      type: 'Go Deluxe',
      status: 'PENDING',
      carId: null,
    });

    await expect(handleRemoteOrderPush(buildMessage(), 'background')).resolves.toBe('cancelled');
    expect(mockDisplayNotification).not.toHaveBeenCalled();
  });

  it('does not display a push that arrives while the order decline cooldown is active', async () => {
    useOrderStore.setState({
      ordersQueue: [],
      declinedOrderTimestamps: { 'order-1': Date.now() },
    });
    mockGetOrder.mockResolvedValue({ createdAt: new Date().toISOString(),
      id: 'order-1',
      type: 'Go Deluxe',
      status: 'PENDING',
      carId: null,
    });

    await expect(handleRemoteOrderPush(buildMessage(), 'foreground')).resolves.toBe('ignored');

    expect(mockGetOrder).not.toHaveBeenCalled();
    expect(mockDisplayNotification).not.toHaveBeenCalled();
    expect(mockCancelNotification).toHaveBeenCalledWith('order-order-1');
  });

  it('deduplicates repeated stream deliveries for the same order event', async () => {
    mockGetOrder.mockResolvedValue({ createdAt: new Date().toISOString(), id: 'order-1', type: 'Go Deluxe', status: 'PENDING', carId: null });
    const message = buildMessage();

    await expect(handleRemoteOrderPush(message, 'background')).resolves.toBe('displayed');
    await expect(handleRemoteOrderPush(message, 'background')).resolves.toBe('ignored');

    expect(mockDisplayNotification).toHaveBeenCalledTimes(1);
    expect(mockGetOrder).toHaveBeenCalledTimes(1);
  });

  it('allows a verified reoffer for the same order when offerId changes', async () => {
    mockGetOrder.mockResolvedValue({ createdAt: new Date().toISOString(), id: 'order-1', type: 'Go Deluxe', status: 'PENDING', carId: null });

    await expect(handleRemoteOrderPush(buildMessage(), 'background')).resolves.toBe('displayed');
    await expect(handleRemoteOrderPush(buildMessage({
      offerId: 'offer-reoffer-2',
      offerKind: 'REOFFER',
    }), 'background')).resolves.toBe('displayed');

    expect(mockDisplayNotification).toHaveBeenCalledTimes(2);
    expect(mockDisplayNotification).toHaveBeenLastCalledWith(expect.objectContaining({
      title: 'Nuevo viaje disponible',
      data: expect.objectContaining({
        orderId: 'order-1',
        offerId: 'offer-reoffer-2',
        offerKind: 'REOFFER',
      }),
    }));
  });

  it('persists a notification tap until order management is ready', async () => {
    let foregroundHandler: ((event: any) => void) | undefined;
    mockOnForegroundEvent.mockImplementation((handler) => {
      foregroundHandler = handler;
      return jest.fn();
    });
    const listener = jest.fn();
    const unregisterListener = registerOrderPushListener(listener);
    const cleanup = registerNotificationOpenedHandler();
    const data = buildMessage().data;

    foregroundHandler?.({
      type: 'PRESS',
      detail: { notification: { id: 'order-order-1', data } },
    });
    await new Promise(resolve => setImmediate(resolve));

    expect(listener).toHaveBeenCalledWith(expect.objectContaining({
      orderId: 'order-1',
      source: 'press',
    }));
    await expect(consumePendingOrderPush()).resolves.toEqual(expect.objectContaining({ orderId: 'order-1' }));

    unregisterListener();
    cleanup();
  });

  it('rechecks expiry when consuming a push saved before the app closed', async () => {
    const data = buildMessage({ createdAt: new Date(Date.now() - 120_000).toISOString(), expiresAt: new Date(Date.now() - 60_000).toISOString() }).data;
    const event = parseOrderPushEvent(data, 'quit')!;
    await storePendingOrderPush({ ...event, expired: false });
    await expect(consumePendingOrderPush()).resolves.toBeNull();
    await expect(consumePendingOrderPush()).resolves.toBeNull();
  });

  it('rejects a newly delivered push for an old server order', async () => {
    mockGetOrder.mockResolvedValueOnce({ id: 'order-1', type: 'Go Deluxe', status: 'PENDING', carId: null,
      createdAt: new Date(Date.now() - 3_600_000).toISOString(), updatedAt: new Date().toISOString() });
    await expect(handleRemoteOrderPush(buildMessage(), 'background')).resolves.toBe('cancelled');
    expect(mockDisplayNotification).not.toHaveBeenCalled();
  });
});
