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
      void 0;
    }
  });
}

// ── Helpers de import dinámico (resistentes a errores de native module) ─────────

const getMessaging = (): any | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('@react-native-firebase/messaging').default();
  } catch (err) {
    void 0;
    return null;
  }
};

const getNotifee = (): any | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('@notifee/react-native').default;
  } catch (err) {
    void 0;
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
    void 0;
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
    void 0;
  }
}

// ── Permisos ──────────────────────────────────────────────────────────────────

export async function requestNotificationPermission(): Promise<boolean> {
  const messaging = getMessaging();
  if (!messaging) {
    void 0;
    return false;
  }
  try {
    const status = await messaging.requestPermission();
    const granted = status === 1 || status === 2 || status === 3;
    void 0;
    return granted;
  } catch (e) {
    void 0;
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
      void 0;
    }
    return token || null;
  } catch (e) {
    void 0;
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
    void 0;
  } finally {
    await clearCachedFCMToken();
  }
}

// ── Mostrar notificación local ────────────────────────────────────────────────

export async function showLocalNotification(payload: PushNotificationPayload): Promise<void> {
  const notifee = getNotifee();
  const enums = getNotifeeEnums();
  if (!notifee || !enums) {
    void 0;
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
    void 0;
  }
}

// ── Listeners ─────────────────────────────────────────────────────────────────

export function registerForegroundMessageHandler(): () => void {
  const messaging = getMessaging();
  if (!messaging) {
    void 0;
    return () => {};
  }
  try {
    void 0;
    return messaging.onMessage(async (msg: any) => {
      void 0;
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
    void 0;
    return;
  }
  try {
    void 0;
    messaging.setBackgroundMessageHandler(async (msg: any) => {
      void 0;
      // Si el mensaje contiene un objeto 'notification', el SDK de Firebase ya muestra
      // la notificación automáticamente en el sistema cuando la app está en background.
      // Evitamos duplicarla aquí.
      if (msg.notification) {
        void 0;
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
          void 0;
        }
      });
    }
  } catch (e) {
    void 0;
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
    void 0;
    return null;
  }
}
