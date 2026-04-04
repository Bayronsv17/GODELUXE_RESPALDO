/**
 * dndService.ts — Modo No Molestar automático durante viajes activos
 *
 * Estrategia de supresión a dos niveles:
 *
 * NIVEL 1 (implementado aquí — sin permisos extra):
 *   - Un flag de memoria `_isDriving` que cualquier parte de la app puede consultar
 *     antes de mostrar una notificación local para suprimirla si el conductor está en ruta.
 *   - Persiste el estado en AsyncStorage para recuperarlo tras un restart.
 *
 * NIVEL 2 (comentado, requiere permiso especial del OS):
 *   - Android: ACCESS_NOTIFICATION_POLICY → NotificationManager.setInterruptionFilter()
 *   - iOS: no existe API pública para controlar DND (limitación del SO).
 *   - Descomentar el bloque NativeModules cuando se agregue el módulo nativo.
 *
 * Uso:
 *   import { enterDrivingMode, exitDrivingMode, isDrivingMode } from './dndService';
 *
 *   // Al aceptar viaje:
 *   await enterDrivingMode();
 *
 *   // Al completar/cancelar:
 *   await exitDrivingMode();
 *
 *   // Antes de mostrar una notificación local:
 *   if (!isDrivingMode()) { showLocalNotification(...); }
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
// import { NativeModules, Platform } from 'react-native';

const DND_KEY = '@godeluxe_driving_mode';

// ── Estado en memoria (synchronous read) ──────────────────────────────────────
let _isDriving = false;

/** Lee el estado en memoria. No requiere await — siempre sincrónico. */
export function isDrivingMode(): boolean {
    return _isDriving;
}

// ── API pública ───────────────────────────────────────────────────────────────

/**
 * Activa el modo conducción:
 * - Levanta el flag en memoria.
 * - Persiste en AsyncStorage (supervivencia a reinicios).
 * - (Opcional) Activa DND del OS si el módulo nativo está disponible.
 */
export async function enterDrivingMode(): Promise<void> {
    _isDriving = true;
    await AsyncStorage.setItem(DND_KEY, '1');

    // ── Nivel 2: DND nativo (descomentar cuando el módulo nativo esté listo) ──
    // if (Platform.OS === 'android' && NativeModules.DndModule) {
    //   NativeModules.DndModule.enableDnd();
    // }

    console.log('[DND] Modo conducción ACTIVADO — notificaciones externas suprimidas.');
}

/**
 * Desactiva el modo conducción:
 * - Baja el flag en memoria.
 * - Limpia AsyncStorage.
 * - (Opcional) Restaura DND del OS.
 */
export async function exitDrivingMode(): Promise<void> {
    _isDriving = false;
    await AsyncStorage.removeItem(DND_KEY);

    // ── Nivel 2: restaurar DND nativo ─────────────────────────────────────────
    // if (Platform.OS === 'android' && NativeModules.DndModule) {
    //   NativeModules.DndModule.disableDnd();
    // }

    console.log('[DND] Modo conducción DESACTIVADO — notificaciones restauradas.');
}

/**
 * Restaura el estado desde AsyncStorage al arrancar la app.
 * Llamar desde App.tsx en useEffect inicial.
 */
export async function restoreDrivingModeState(): Promise<void> {
    const stored = await AsyncStorage.getItem(DND_KEY);
    _isDriving = stored === '1';
    if (_isDriving) {
        console.log('[DND] Estado restaurado: modo conducción activo.');
    }
}
