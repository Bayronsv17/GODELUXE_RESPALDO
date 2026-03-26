/**
 * pushNotificationService.ts
 *
 * Servicio de notificaciones push para Android (FCM) e iOS (APNs).
 *
 * Estrategia:
 *   1. Al ponerse ONLINE, solicitar permisos de notificación.
 *   2. Obtener el FCM token del dispositivo.
 *   3. Guardar el token en DynamoDB (campo `fcmToken` del Provider).
 *   4. El backend (Lambda/AppSync) usa ese token para enviar notificaciones
 *      cuando hay una nueva orden cerca del conductor.
 *
 * Requisito previo:
 *   - Agregar @notifee/react-native y @react-native-firebase/messaging:
 *     npm install @notifee/react-native @react-native-firebase/app @react-native-firebase/messaging
 *   - Configurar google-services.json en android/app/
 *   - Agregar el plugin de Firebase en android/build.gradle
 *
 * Mientras tanto, este archivo provee un mock funcional que registra
 * el token localmente y está listo para conectar cuando se configure Firebase.
 */

import { Platform, PermissionsAndroid } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const FCM_TOKEN_KEY = '@godeluxe_fcm_token';

// ── Tipos ──────────────────────────────────────────────────────────────────────

export interface PushNotificationPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

// ── Solicitar permisos ─────────────────────────────────────────────────────────

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    if (Platform.Version >= 33) {
      // Android 13+ requiere permiso explícito
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    }
    // Android < 13 no requiere permiso explícito
    return true;
  }

  // iOS: usar @react-native-firebase/messaging cuando esté instalado
  // const authStatus = await messaging().requestPermission();
  // return authStatus === messaging.AuthorizationStatus.AUTHORIZED;
  return true;
}

// ── Obtener y cachear el FCM token ─────────────────────────────────────────────

/**
 * Obtiene el FCM token del dispositivo.
 *
 * Cuando @react-native-firebase/messaging esté instalado, descomentar:
 *   import messaging from '@react-native-firebase/messaging';
 *   const token = await messaging().getToken();
 *
 * Por ahora retorna el token cacheado o un placeholder.
 */
export async function getFCMToken(): Promise<string | null> {
  try {
    // Devolver token cacheado si existe
    const cached = await AsyncStorage.getItem(FCM_TOKEN_KEY);
    if (cached) return cached;

    // TODO: Descomentar cuando @react-native-firebase/messaging esté instalado:
    // import messaging from '@react-native-firebase/messaging';
    // const token = await messaging().getToken();
    // await AsyncStorage.setItem(FCM_TOKEN_KEY, token);
    // return token;

    return null;
  } catch (err) {
    console.warn('pushNotificationService: getFCMToken failed', err);
    return null;
  }
}

// ── Mostrar notificación local ─────────────────────────────────────────────────

/**
 * Muestra una notificación local (sin Firebase).
 * Usar cuando la app recibe un mensaje WebSocket pero está en background.
 *
 * Para producción: reemplazar con notifee o @react-native-firebase/messaging.
 */
export async function showLocalNotification(payload: PushNotificationPayload): Promise<void> {
  // TODO: Implementar con @notifee/react-native:
  // import notifee, { AndroidImportance } from '@notifee/react-native';
  // const channelId = await notifee.createChannel({
  //   id: 'godeluxe_orders',
  //   name: 'Nuevas órdenes',
  //   importance: AndroidImportance.HIGH,
  //   sound: 'default',
  // });
  // await notifee.displayNotification({
  //   title: payload.title,
  //   body: payload.body,
  //   data: payload.data,
  //   android: { channelId, importance: AndroidImportance.HIGH, pressAction: { id: 'default' } },
  // });
  console.log('[PushNotification]', payload.title, '-', payload.body);
}

// ── Listener de mensajes en background ────────────────────────────────────────

/**
 * Registra el handler de mensajes en background (Firebase).
 * Llamar desde index.js ANTES del AppRegistry.
 *
 * Descomentar cuando @react-native-firebase/messaging esté instalado:
 */
export function registerBackgroundMessageHandler(): void {
  // import messaging from '@react-native-firebase/messaging';
  // messaging().setBackgroundMessageHandler(async (remoteMessage) => {
  //   await showLocalNotification({
  //     title: remoteMessage.notification?.title ?? 'Nuevo viaje disponible',
  //     body: remoteMessage.notification?.body ?? 'Hay un viaje cerca de ti',
  //     data: remoteMessage.data as Record<string, string>,
  //   });
  // });
}

// ── Inicializar todo el servicio ───────────────────────────────────────────────

export async function initializePushNotifications(): Promise<string | null> {
  const hasPermission = await requestNotificationPermission();
  if (!hasPermission) {
    console.warn('pushNotificationService: notifications permission denied');
    return null;
  }
  const token = await getFCMToken();
  return token;
}
