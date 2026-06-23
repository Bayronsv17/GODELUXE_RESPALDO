/**
 * pushNotificationService.ts
 *
 * Servicio de notificaciones push para Android (FCM) e iOS (APNs).
 *
 * Usa imports dinámicos (require dentro de try/catch) para ser tolerante
 * a fallos cuando Firebase no está completamente configurado.
 * Con el google-services.json placeholder, los permisos y token
 * fallaran silenciosamente — la app funciona con normalidad.
 *
 * Para activar push notifications reales:
 *   1. Obtener google-services.json real de Firebase Console
 *   2. Reemplazar android/app/google-services.json
 *   3. Ejecutar: npx react-native run-android
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// ── Constantes ─────────────────────────────────────────────────────────────────

const FCM_TOKEN_KEY = '@godeluxe_fcm_token';
export const ORDERS_CHANNEL_ID = 'godeluxe_orders';

// ── Tipos ──────────────────────────────────────────────────────────────────────

export interface PushNotificationPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

const orderPushListeners = new Set<() => void>();

export function registerOrderPushListener(listener: () => void): () => void {
  orderPushListeners.add(listener);
  return () => {
    orderPushListeners.delete(listener);
  };
}

function notifyOrderPushListeners(): void {
  orderPushListeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.warn('[PushNotification] order push listener error:', e);
    }
  });
}

// ── Helpers de import dinámico (resistentes a errores de native module) ─────────

const getMessaging = (): any | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('@react-native-firebase/messaging').default();
  } catch (err) {
    console.warn('[PushNotification] getMessaging error:', err);
    return null;
  }
};

const getNotifee = (): any | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('@notifee/react-native').default;
  } catch (err) {
    console.warn('[PushNotification] getNotifee error:', err);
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
    console.warn('[PushNotification] getNotifeeEnums error:', err);
    return null;
  }
};

// ── Canal Android ─────────────────────────────────────────────────────────────

export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const notifee = getNotifee();
  const enums = getNotifeeEnums();
  if (!notifee || !enums) return;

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
  } catch (e) {
    console.warn('[PushNotification] ensureAndroidChannel error:', e);
  }
}

// ── Permisos ──────────────────────────────────────────────────────────────────

export async function requestNotificationPermission(): Promise<boolean> {
  const messaging = getMessaging();
  if (!messaging) {
    console.log('[PushNotification] Firebase no disponible — permisos omitidos');
    return false;
  }
  try {
    const status = await messaging.requestPermission();
    const granted = status === 1 || status === 2 || status === 3;
    console.log('[PushNotification] Permission status:', status, 'granted:', granted);
    return granted;
  } catch (e) {
    console.warn('[PushNotification] requestPermission error:', e);
    return false;
  }
}

// ── FCM Token ─────────────────────────────────────────────────────────────────

export async function getFCMToken(): Promise<string | null> {
  const messaging = getMessaging();
  if (!messaging) return null;
  try {
    const token = await messaging.getToken();
    if (token) {
      await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
      console.log('[PushNotification] FCM Token obtenido:', token.substring(0, 20) + '...');
    }
    return token || null;
  } catch (e) {
    console.warn('[PushNotification] getFCMToken error:', e);
    return null;
  }
}

export async function clearCachedFCMToken(): Promise<void> {
  await AsyncStorage.removeItem(FCM_TOKEN_KEY);
}

/**
 * Revoca el token FCM local del dispositivo.
 *
 * Se usa cuando el conductor se desconecta para evitar que el backend siga
 * teniendo un token válido y pueda seguir enviando notificaciones.
 */
export async function revokeFCMToken(): Promise<void> {
  const messaging = getMessaging();
  try {
    if (messaging?.deleteToken) {
      await messaging.deleteToken();
    }
  } catch (e) {
    console.warn('[PushNotification] revokeFCMToken deleteToken error:', e);
  } finally {
    await clearCachedFCMToken();
  }
}

// ── Mostrar notificación local ────────────────────────────────────────────────

export async function showLocalNotification(payload: PushNotificationPayload): Promise<void> {
  const notifee = getNotifee();
  const enums = getNotifeeEnums();
  if (!notifee || !enums) {
    console.log('[PushNotification] showLocalNotification (notifee no disponible):', payload.title);
    return;
  }
  try {
    await ensureAndroidChannel();
    await notifee.displayNotification({
      title: `<b>${payload.title}</b>`,
      body: payload.body,
      data: payload.data,
      android: {
        channelId: ORDERS_CHANNEL_ID,
        importance: enums.AndroidImportance.HIGH,
        visibility: enums.AndroidVisibility.PUBLIC,
        pressAction: { id: 'default', launchActivity: 'default' },
        actions: [{ title: '✅ Ver viaje', pressAction: { id: 'open_order', launchActivity: 'default' } }],
        smallIcon: 'ic_launcher',
        color: '#0f172a',
        sound: 'default',
      },
      ios: { sound: 'default', badgeCount: 1 },
    });
  } catch (e) {
    console.warn('[PushNotification] showLocalNotification error:', e);
  }
}

// ── Listeners ─────────────────────────────────────────────────────────────────

export function registerForegroundMessageHandler(): () => void {
  const messaging = getMessaging();
  if (!messaging) {
    console.warn('[PushNotification] Foreground handler no registrado: messaging no disponible');
    return () => {};
  }
  try {
    console.log('[PushNotification] Foreground handler registrado');
    return messaging.onMessage(async (msg: any) => {
      console.log('[PushNotification] Mensaje FCM en foreground:', {
        messageId: msg.messageId,
        title: msg.notification?.title ?? msg.data?.title,
        data: msg.data,
      });
      await showLocalNotification({
        title: msg.notification?.title ?? 'Nuevo viaje disponible',
        body: msg.notification?.body ?? 'Hay un viaje cerca de ti',
        data: msg.data,
      });
      notifyOrderPushListeners();
    });
  } catch {
    return () => {};
  }
}

export function registerBackgroundMessageHandler(): void {
  const messaging = getMessaging();
  if (!messaging) {
    console.log('[PushNotification] Firebase no disponible — background handler omitido');
    return;
  }
  try {
    console.log('[PushNotification] Background handler registrado');
    messaging.setBackgroundMessageHandler(async (msg: any) => {
      console.log('[PushNotification] Mensaje FCM en background:', {
        messageId: msg.messageId,
        title: msg.notification?.title ?? msg.data?.title,
        data: msg.data,
        hasNotification: Boolean(msg.notification),
      });
      // Si el mensaje contiene un objeto 'notification', el SDK de Firebase ya muestra
      // la notificación automáticamente en el sistema cuando la app está en background.
      // Evitamos duplicarla aquí.
      if (msg.notification) {
        console.log('[PushNotification] Mensaje con notification recibido en background; omitiendo duplicación.');
        return;
      }

      await showLocalNotification({
        title: msg.data?.title ?? 'Nuevo viaje disponible',
        body: msg.data?.body ?? 'Hay un viaje cerca de ti',
        data: msg.data,
      });
    });

    const notifee = getNotifee();
    const enums = getNotifeeEnums();
    if (notifee && enums) {
      notifee.onBackgroundEvent(async ({ type, detail }: any) => {
        if (type === enums.EventType?.PRESS || type === enums.EventType?.ACTION_PRESS) {
          console.log('[PushNotification] Notifee event:', detail.notification?.id);
        }
      });
    }
  } catch (e) {
    console.warn('[PushNotification] registerBackgroundMessageHandler error:', e);
  }
}

export function registerTokenRefreshListener(onNewToken: (token: string) => void): () => void {
  const messaging = getMessaging();
  if (!messaging) return () => {};
  try {
    return messaging.onTokenRefresh(async (token: string) => {
      await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
      onNewToken(token);
    });
  } catch {
    return () => {};
  }
}

// ── Inicialización ────────────────────────────────────────────────────────────

export async function initializePushNotifications(): Promise<string | null> {
  try {
    await ensureAndroidChannel();
    const hasPermission = await requestNotificationPermission();
    if (!hasPermission) return null;
    return await getFCMToken();
  } catch (e) {
    console.warn('[PushNotification] initializePushNotifications error:', e);
    return null;
  }
}
