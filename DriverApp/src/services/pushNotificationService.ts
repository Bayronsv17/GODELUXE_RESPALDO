/**
 * pushNotificationService.ts
 *
 * Android/iOS push notification service backed by Firebase Cloud Messaging and
 * Notifee. The public API is intentionally stable because bootstrap code imports
 * these functions directly.
 */

import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sanitizeDiagnostics } from '../utils/secureDiagnostics';
import { getOrder } from './amplifyDataService';
import { normalizeServiceType } from '../constants/driverConstants';
import { useOrderStore } from '../store/useOrderStore';
import { isOrderInDeclineCooldown, isPendingOfferFresh } from '../utils/orderDiscovery';

const FCM_TOKEN_KEY = '@godeluxe_fcm_token';
const PENDING_ORDER_PUSH_KEY = '@godeluxe_pending_order_push';
const SEEN_ORDER_PUSH_KEY = '@godeluxe_seen_order_push';
const DRIVER_PUSH_SERVICE_KEY = '@godeluxe_driver_push_service';
const SEEN_PUSH_RETENTION_MS = 5 * 60 * 1000;
export const ORDERS_CHANNEL_ID = 'godeluxe_orders';

export type OrderPushType = 'NEW_ORDER' | 'ORDER_UNAVAILABLE';
export type OrderPushSource = 'foreground' | 'background' | 'quit' | 'press';
export type OrderOfferKind = 'INITIAL' | 'REOFFER';

export interface OrderPushEvent {
  type: OrderPushType;
  orderId: string;
  offerId: string;
  offerKind: OrderOfferKind;
  orderType: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  source: OrderPushSource;
  messageId: string | null;
  expired: boolean;
  title?: string;
  body?: string;
  originAddress?: string;
  destAddress?: string;
  fareTotal?: string;
  distance?: string;
}

export interface PushDiagnostics {
  platform: string;
  androidApiLevel: number | null;
  firebaseMessagingAvailable: boolean;
  notifeeAvailable: boolean;
  notificationPermission: 'granted' | 'denied' | 'unavailable' | 'unknown';
  androidChannelId: string | null;
  cachedToken: string | null;
  fcmToken: string | null;
  providerFcmToken?: string | null;
  tokenMatchesProvider?: boolean;
  error?: string;
}

export interface PushInitializationResult {
  success: boolean;
  token: string | null;
  permissionGranted: boolean;
  reason?: string;
  diagnostics: PushDiagnostics;
}

type OrderPushListener = (event: OrderPushEvent) => void | Promise<void>;

const orderPushListeners = new Set<OrderPushListener>();
let activeDriverPushService: string | null = null;

export async function setPushDriverService(service: string | null | undefined): Promise<void> {
  activeDriverPushService = normalizeServiceType(service);
  if (activeDriverPushService) {
    await AsyncStorage.setItem(DRIVER_PUSH_SERVICE_KEY, activeDriverPushService);
  } else {
    await AsyncStorage.removeItem(DRIVER_PUSH_SERVICE_KEY);
  }
}

async function getPushDriverService(): Promise<string | null> {
  if (activeDriverPushService) return activeDriverPushService;
  activeDriverPushService = normalizeServiceType(await AsyncStorage.getItem(DRIVER_PUSH_SERVICE_KEY));
  return activeDriverPushService;
}

export function registerOrderPushListener(listener: OrderPushListener): () => void {
  orderPushListeners.add(listener);
  return () => {
    orderPushListeners.delete(listener);
  };
}

function notifyOrderPushListeners(event: OrderPushEvent): void {
  orderPushListeners.forEach((listener) => {
    try {
      Promise.resolve(listener(event)).catch((e) => {
        logPush('warn', 'Order push listener failed', { error: serializeError(e) });
      });
    } catch (e) {
      logPush('warn', 'Order push listener failed', { error: serializeError(e) });
    }
  });
}

const stringValue = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
};

export function parseOrderPushEvent(
  data: Record<string, unknown> | null | undefined,
  source: OrderPushSource,
  messageId?: string | null,
  now = Date.now(),
): OrderPushEvent | null {
  const type = stringValue(data?.type);
  const orderId = stringValue(data?.orderId);
  if ((type !== 'NEW_ORDER' && type !== 'ORDER_UNAVAILABLE') || !orderId) return null;

  const createdAt = stringValue(data?.createdAt);
  const expiresAt = stringValue(data?.expiresAt);
  const parsedOfferKind = stringValue(data?.offerKind);
  const offerKind: OrderOfferKind = parsedOfferKind === 'REOFFER' ? 'REOFFER' : 'INITIAL';
  const offerId = stringValue(data?.offerId)
    || stringValue(messageId)
    || createdAt
    || `${type}:${orderId}`;
  const createdAtMs = Date.parse(createdAt || '');
  const expiresAtMs = Date.parse(expiresAt || '');
  const hasValidWindow = Number.isFinite(createdAtMs)
    && Number.isFinite(expiresAtMs)
    && expiresAtMs >= createdAtMs
    && createdAtMs <= now + 60_000;

  return {
    type,
    orderId,
    offerId,
    offerKind,
    orderType: stringValue(data?.orderType),
    createdAt,
    expiresAt,
    source,
    messageId: stringValue(messageId),
    expired: !hasValidWindow || now > expiresAtMs,
    title: stringValue(data?.title) ?? undefined,
    body: stringValue(data?.body) ?? undefined,
    originAddress: stringValue(data?.originAddress) ?? undefined,
    destAddress: stringValue(data?.destAddress) ?? undefined,
    fareTotal: stringValue(data?.fareTotal) ?? undefined,
    distance: stringValue(data?.distance) ?? undefined,
  };
}

const notificationIdForOrder = (orderId: string) => `order-${orderId}`;

export async function storePendingOrderPush(event: OrderPushEvent): Promise<void> {
  await AsyncStorage.setItem(PENDING_ORDER_PUSH_KEY, JSON.stringify(event));
}

export async function consumePendingOrderPush(): Promise<OrderPushEvent | null> {
  const raw = await AsyncStorage.getItem(PENDING_ORDER_PUSH_KEY);
  if (!raw) return null;
  await AsyncStorage.removeItem(PENDING_ORDER_PUSH_KEY);
  try {
    const saved = JSON.parse(raw) as OrderPushEvent;
    const event = parseOrderPushEvent(saved as unknown as Record<string, unknown>, saved.source, saved.messageId);
    if (!event || (event.type === 'NEW_ORDER' && event.expired)) return null;
    return event;
  } catch {
    return null;
  }
}

export async function clearPendingOrderPush(orderId?: string): Promise<void> {
  if (!orderId) {
    await AsyncStorage.removeItem(PENDING_ORDER_PUSH_KEY);
    return;
  }
  const raw = await AsyncStorage.getItem(PENDING_ORDER_PUSH_KEY);
  if (!raw) return;
  try {
    const pending = JSON.parse(raw) as OrderPushEvent;
    if (pending.orderId !== orderId) return;
  } catch {
    // Corrupt pending state should never survive another push lifecycle.
  }
  await AsyncStorage.removeItem(PENDING_ORDER_PUSH_KEY);
}

async function publishOrderPushEvent(event: OrderPushEvent): Promise<void> {
  await storePendingOrderPush(event);
  notifyOrderPushListeners(event);
}

async function hasSeenRemotePush(event: OrderPushEvent, now = Date.now()): Promise<boolean> {
  let seen: Record<string, number> = {};
  try {
    const raw = await AsyncStorage.getItem(SEEN_ORDER_PUSH_KEY);
    if (raw) seen = JSON.parse(raw) as Record<string, number>;
  } catch {
    seen = {};
  }

  seen = Object.fromEntries(Object.entries(seen).filter(([, timestamp]) => now - timestamp < SEEN_PUSH_RETENTION_MS));
  const key = `${event.type}:${event.orderId}:${event.offerId}`;
  if (seen[key]) return true;
  seen[key] = now;
  await AsyncStorage.setItem(SEEN_ORDER_PUSH_KEY, JSON.stringify(seen));
  return false;
}

const serializeError = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
};

const logPush = (level: 'info' | 'warn' | 'error', message: string, meta?: Record<string, unknown> | PushDiagnostics) => {
  if (typeof __DEV__ !== 'undefined' && !__DEV__) return;
  const payload = sanitizeDiagnostics(meta ? { message, ...meta } : message);
  if (level === 'error') {
    console.error('[push]', payload);
    return;
  }
  if (level === 'warn') {
    console.warn('[push]', payload);
    return;
  }
  console.info('[push]', payload);
};

const getAndroidApiLevel = (): number | null => {
  if (Platform.OS !== 'android') return null;
  const version = Platform.Version;
  return typeof version === 'number' ? version : Number.parseInt(String(version), 10);
};

const getMessaging = (): any | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('@react-native-firebase/messaging').default();
  } catch (err) {
    logPush('warn', 'Firebase messaging native module is unavailable', { error: serializeError(err) });
    return null;
  }
};

const getNotifee = (): any | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('@notifee/react-native').default;
  } catch (err) {
    logPush('warn', 'Notifee native module is unavailable', { error: serializeError(err) });
    return null;
  }
};

const getNotifeeEnums = (): { AndroidImportance: any; AndroidVisibility: any; EventType: any } | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@notifee/react-native');
    return {
      AndroidImportance: mod.AndroidImportance,
      AndroidVisibility: mod.AndroidVisibility,
      EventType: mod.EventType,
    };
  } catch (err) {
    logPush('warn', 'Notifee enums are unavailable', { error: serializeError(err) });
    return null;
  }
};

export async function ensureAndroidChannel(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const notifee = getNotifee();
  const enums = getNotifeeEnums();
  if (!notifee || !enums) return false;

  try {
    await notifee.createChannel({
      id: ORDERS_CHANNEL_ID,
      name: 'Nuevos Viajes',
      description: 'Notificaciones de alta prioridad para nuevas solicitudes de viaje',
      importance: enums.AndroidImportance.HIGH,
      visibility: enums.AndroidVisibility.PUBLIC,
      sound: 'default',
      vibration: true,
      vibrationPattern: [300, 500, 300, 500],
    });
    logPush('info', 'Android notification channel ensured', { channelId: ORDERS_CHANNEL_ID });
    return true;
  } catch (e) {
    logPush('warn', 'Could not create Android notification channel', { error: serializeError(e) });
    return false;
  }
}

export async function cancelOrderNotification(orderId: string): Promise<void> {
  const notifee = getNotifee();
  if (!notifee?.cancelNotification) return;
  try {
    await notifee.cancelNotification(notificationIdForOrder(orderId));
  } catch (e) {
    logPush('warn', 'Could not cancel order notification', {
      orderId,
      error: serializeError(e),
    });
  }
}

async function displayValidatedOrderNotification(event: OrderPushEvent): Promise<void> {
  const notifee = getNotifee();
  if (!notifee?.displayNotification) return;
  await ensureAndroidChannel();

  await notifee.displayNotification({
    id: notificationIdForOrder(event.orderId),
    title: event.title || 'Nuevo viaje disponible',
    body: event.body || 'Toca para revisar la solicitud',
    data: {
      type: event.type,
      orderId: event.orderId,
      offerId: event.offerId,
      offerKind: event.offerKind,
      orderType: event.orderType || '',
      createdAt: event.createdAt || '',
      expiresAt: event.expiresAt || '',
      title: event.title || '',
      body: event.body || '',
      originAddress: event.originAddress || '',
      destAddress: event.destAddress || '',
      fareTotal: event.fareTotal || '',
      distance: event.distance || '',
    },
    android: {
      channelId: ORDERS_CHANNEL_ID,
      pressAction: { id: 'OPEN_ORDER', launchActivity: 'default' },
      sound: 'default',
      tag: notificationIdForOrder(event.orderId),
    },
    ios: { sound: 'default' },
  });
}

export async function handleRemoteOrderPush(
  message: any,
  source: 'foreground' | 'background',
): Promise<'displayed' | 'published' | 'cancelled' | 'ignored'> {
  const event = parseOrderPushEvent(message?.data, source, message?.messageId);
  const fallbackOrderId = stringValue(message?.data?.orderId);
  if (!event) {
    if (fallbackOrderId) await cancelOrderNotification(fallbackOrderId);
    logPush('warn', 'Invalid order push ignored', { source, messageId: message?.messageId ?? null });
    return 'ignored';
  }

  if (event.type === 'ORDER_UNAVAILABLE') {
    await cancelOrderNotification(event.orderId);
    if (source === 'foreground') {
      await publishOrderPushEvent(event);
    }
    logPush('info', 'Unavailable order notification cancelled', {
      orderId: event.orderId,
      source,
    });
    return source === 'foreground' ? 'published' : 'cancelled';
  }

  if (event.expired) {
    await cancelOrderNotification(event.orderId);
    logPush('info', 'Expired order push discarded', {
      orderId: event.orderId,
      source,
    });
    return 'cancelled';
  }

  if (await hasSeenRemotePush(event)) {
    logPush('info', 'Duplicate order push ignored', { orderId: event.orderId, source });
    return 'ignored';
  }

  const declinedAt = useOrderStore.getState().declinedOrderTimestamps[event.orderId];
  if (isOrderInDeclineCooldown(declinedAt)) {
    await cancelOrderNotification(event.orderId);
    logPush('info', 'Order push suppressed during local decline cooldown', {
      orderId: event.orderId,
      source,
    });
    return 'ignored';
  }

  try {
    const order = await getOrder(event.orderId);
    const payloadService = normalizeServiceType(event.orderType);
    const orderService = normalizeServiceType(order?.type);
    const driverService = normalizeServiceType(await getPushDriverService());
    const available = Boolean(order && isPendingOfferFresh(order));
    const serviceMatches = Boolean(
      driverService
      && orderService
      && driverService === orderService
      && (!payloadService || payloadService === orderService)
    );

    if (!available || !serviceMatches) {
      await cancelOrderNotification(event.orderId);
      logPush('info', 'Order push discarded after AppSync validation', {
        orderId: event.orderId,
        source,
        status: order?.status ?? null,
        assigned: Boolean(order?.carId),
        serviceMatches,
        driverService,
        orderService,
      });
      return 'cancelled';
    }

    if (source === 'foreground') {
      await publishOrderPushEvent(event);
      logPush('info', 'foreground_silent', {
        orderId: event.orderId,
        offerId: event.offerId,
        offerKind: event.offerKind,
      });
      return 'published';
    }

    await displayValidatedOrderNotification(event);
    return 'displayed';
  } catch (e) {
    await cancelOrderNotification(event.orderId);
    logPush('warn', 'Order push validation failed; notification suppressed', {
      orderId: event.orderId,
      source,
      error: serializeError(e),
    });
    return 'cancelled';
  }
}

async function handleOrderNotificationPress(
  data: Record<string, unknown> | null | undefined,
  source: 'background' | 'quit' | 'press',
  messageId?: string | null,
): Promise<void> {
  const event = parseOrderPushEvent(data, source, messageId);
  if (!event) return;
  await cancelOrderNotification(event.orderId);
  if (event.type === 'NEW_ORDER' && event.expired) {
    await clearPendingOrderPush(event.orderId);
    return;
  }
  await publishOrderPushEvent(event);
}

export async function requestNotificationPermission(): Promise<boolean> {
  const messaging = getMessaging();
  if (!messaging) return false;

  try {
    if (Platform.OS === 'android') {
      const apiLevel = getAndroidApiLevel();

      if (apiLevel != null && apiLevel >= 33) {
        const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
        const alreadyGranted = await PermissionsAndroid.check(permission);

        if (!alreadyGranted) {
          const result = await PermissionsAndroid.request(permission);
          const granted = result === PermissionsAndroid.RESULTS.GRANTED;
          logPush(granted ? 'info' : 'warn', 'Android notification permission requested', {
            apiLevel,
            result,
          });
          return granted;
        }

        logPush('info', 'Android notification permission already granted', { apiLevel });
      }

      return true;
    }

    const status = await messaging.requestPermission();
    const granted = status === 1 || status === 2 || status === 3;
    logPush(granted ? 'info' : 'warn', 'Notification permission resolved', { status, granted });
    return granted;
  } catch (e) {
    logPush('warn', 'Notification permission request failed', { error: serializeError(e) });
    return false;
  }
}

export async function getFCMToken(): Promise<string | null> {
  const messaging = getMessaging();
  if (!messaging) return null;

  try {
    const token = await messaging.getToken();

    if (token) {
      await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
      logPush('info', 'FCM token obtained and cached', { tokenPreview: `${token.slice(0, 12)}...` });
    } else {
      logPush('warn', 'Firebase returned an empty FCM token');
    }

    return token || null;
  } catch (e) {
    logPush('warn', 'Could not obtain FCM token', { error: serializeError(e) });
    return null;
  }
}

/** Returns the last token obtained by Firebase without touching native APIs. */
export async function getCachedFCMToken(): Promise<string | null> {
  return (await AsyncStorage.getItem(FCM_TOKEN_KEY)) || null;
}

export async function clearCachedFCMToken(): Promise<void> {
  activeDriverPushService = null;
  await AsyncStorage.multiRemove([
    FCM_TOKEN_KEY,
    PENDING_ORDER_PUSH_KEY,
    SEEN_ORDER_PUSH_KEY,
    DRIVER_PUSH_SERVICE_KEY,
  ]);
}

export async function revokeFCMToken(): Promise<void> {
  const messaging = getMessaging();
  try {
    if (messaging?.deleteToken) {
      await messaging.deleteToken();
      logPush('info', 'FCM token revoked from Firebase');
    }
  } catch (e) {
    logPush('warn', 'Could not revoke FCM token from Firebase', { error: serializeError(e) });
  } finally {
    await clearCachedFCMToken();
  }
}

export function registerForegroundMessageHandler(): () => void {
  const messaging = getMessaging();
  if (!messaging) return () => {};

  try {
    return messaging.onMessage(async (msg: any) => {
      logPush('info', 'Foreground FCM message received', { messageId: msg.messageId ?? null });
      await handleRemoteOrderPush(msg, 'foreground');
    });
  } catch (e) {
    logPush('warn', 'Could not register foreground push handler', { error: serializeError(e) });
    return () => {};
  }
}

export function registerNotificationOpenedHandler(): () => void {
  const messaging = getMessaging();
  const notifee = getNotifee();
  const enums = getNotifeeEnums();
  if (!messaging && !notifee) return () => {};

  const handleOpen = (msg: any, source: 'background' | 'quit') => {
    logPush('info', 'Order push opened app', {
      source,
      messageId: msg?.messageId ?? null,
      orderId: msg?.data?.orderId ?? null,
      type: msg?.data?.type ?? null,
    });
    handleOrderNotificationPress(msg?.data, source, msg?.messageId).catch((e) => {
      logPush('warn', 'Could not persist opened order push', { error: serializeError(e) });
    });
  };

  let unsubscribeMessaging = () => {};
  let unsubscribeNotifee = () => {};

  try {
    if (messaging) {
      unsubscribeMessaging = messaging.onNotificationOpenedApp((msg: any) => {
        handleOpen(msg, 'background');
      });

      messaging.getInitialNotification?.()
        .then((msg: any) => {
          if (msg) handleOpen(msg, 'quit');
        })
        .catch((e: unknown) => {
          logPush('warn', 'Could not read initial push notification', { error: serializeError(e) });
        });
    }

    if (notifee && enums) {
      unsubscribeNotifee = notifee.onForegroundEvent?.(({ type, detail }: any) => {
        if (type !== enums.EventType?.PRESS && type !== enums.EventType?.ACTION_PRESS) return;
        handleOrderNotificationPress(detail?.notification?.data, 'press', detail?.notification?.id)
          .catch((e) => logPush('warn', 'Could not handle Notifee press', { error: serializeError(e) }));
      }) || (() => {});

      notifee.getInitialNotification?.()
        .then((initial: any) => {
          if (!initial?.notification) return;
          return handleOrderNotificationPress(
            initial.notification.data,
            'quit',
            initial.notification.id,
          );
        })
        .catch((e: unknown) => {
          logPush('warn', 'Could not read initial Notifee notification', { error: serializeError(e) });
        });
    }
  } catch (e) {
    logPush('warn', 'Could not register notification-open push handler', { error: serializeError(e) });
    return () => {};
  }

  return () => {
    unsubscribeMessaging();
    unsubscribeNotifee();
  };
}

export function registerBackgroundMessageHandler(): void {
  const messaging = getMessaging();
  if (!messaging) return;

  try {
    messaging.setBackgroundMessageHandler(async (msg: any) => {
      logPush('info', 'Background FCM message received', { messageId: msg.messageId ?? null });
      await handleRemoteOrderPush(msg, 'background');
    });

    const notifee = getNotifee();
    const enums = getNotifeeEnums();
    if (notifee && enums) {
      notifee.onBackgroundEvent(async ({ type, detail }: any) => {
        if (type === enums.EventType?.PRESS || type === enums.EventType?.ACTION_PRESS) {
          logPush('info', 'Background notification pressed', {
            type,
            notificationId: detail?.notification?.id ?? null,
          });
          await handleOrderNotificationPress(
            detail?.notification?.data,
            'press',
            detail?.notification?.id,
          );
        }
      });
    }
  } catch (e) {
    logPush('warn', 'Could not register background push handler', { error: serializeError(e) });
  }
}

export function registerTokenRefreshListener(onNewToken: (token: string) => void): () => void {
  const messaging = getMessaging();
  if (!messaging) return () => {};

  try {
    return messaging.onTokenRefresh(async (token: string) => {
      await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
      logPush('info', 'FCM token refreshed and cached', { tokenPreview: `${token.slice(0, 12)}...` });
      onNewToken(token);
    });
  } catch (e) {
    logPush('warn', 'Could not register FCM token refresh listener', { error: serializeError(e) });
    return () => {};
  }
}

export async function getPushDiagnostics(providerFcmToken?: string | null): Promise<PushDiagnostics> {
  const messaging = getMessaging();
  const notifee = getNotifee();
  let notificationPermission: PushDiagnostics['notificationPermission'] = 'unknown';
  let fcmToken: string | null = null;
  let error: string | undefined;

  try {
    if (Platform.OS === 'android') {
      const apiLevel = getAndroidApiLevel();
      notificationPermission = apiLevel != null && apiLevel >= 33
        ? (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) ? 'granted' : 'denied')
        : 'granted';
    } else if (messaging?.hasPermission) {
      const status = await messaging.hasPermission();
      notificationPermission = status === 1 || status === 2 || status === 3 ? 'granted' : 'denied';
    } else {
      notificationPermission = messaging ? 'unknown' : 'unavailable';
    }
  } catch (e) {
    notificationPermission = 'unknown';
    error = serializeError(e);
  }

  try {
    if (messaging?.getToken && notificationPermission !== 'denied') {
      fcmToken = await messaging.getToken();
      if (fcmToken) await AsyncStorage.setItem(FCM_TOKEN_KEY, fcmToken);
    }
  } catch (e) {
    error = error ?? serializeError(e);
  }

  const cachedToken = await AsyncStorage.getItem(FCM_TOKEN_KEY);

  return {
    platform: Platform.OS,
    androidApiLevel: getAndroidApiLevel(),
    firebaseMessagingAvailable: Boolean(messaging),
    notifeeAvailable: Boolean(notifee),
    notificationPermission,
    androidChannelId: Platform.OS === 'android' && notifee ? ORDERS_CHANNEL_ID : null,
    cachedToken,
    fcmToken,
    providerFcmToken,
    tokenMatchesProvider: providerFcmToken == null || fcmToken == null ? undefined : providerFcmToken === fcmToken,
    error,
  };
}

export async function initializePushNotificationsDetailed(providerFcmToken?: string | null): Promise<PushInitializationResult> {
  try {
    const channelReady = await ensureAndroidChannel();
    const hasPermission = await requestNotificationPermission();

    if (!hasPermission) {
      const diagnostics = await getPushDiagnostics(providerFcmToken);
      logPush('warn', 'Push initialization stopped: notification permission denied', diagnostics);
      return {
        success: false,
        token: null,
        permissionGranted: false,
        reason: 'NOTIFICATION_PERMISSION_DENIED',
        diagnostics,
      };
    }

    const token = await getFCMToken();
    const diagnostics = await getPushDiagnostics(providerFcmToken);
    const success = Boolean(token);

    logPush(success ? 'info' : 'warn', 'Push initialization completed', {
      success,
      channelReady,
      reason: success ? undefined : 'FCM_TOKEN_UNAVAILABLE',
      diagnostics,
    });

    return {
      success,
      token,
      permissionGranted: true,
      reason: success ? undefined : 'FCM_TOKEN_UNAVAILABLE',
      diagnostics,
    };
  } catch (e) {
    const diagnostics = await getPushDiagnostics(providerFcmToken);
    const reason = serializeError(e);
    logPush('error', 'Push initialization failed', { reason, diagnostics });
    return {
      success: false,
      token: null,
      permissionGranted: false,
      reason,
      diagnostics,
    };
  }
}

export async function initializePushNotifications(): Promise<string | null> {
  const result = await initializePushNotificationsDetailed();
  return result.token;
}
