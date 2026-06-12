/**
 * @format
 *
 * IMPORTANTE: Los handlers de Firebase y Notifee en background/killed deben
 * registrarse ANTES de AppRegistry.registerComponent().
 * Ver: https://rnfirebase.io/messaging/usage#background--quit-state-messages
 */

import 'react-native-get-random-values';
import 'react-native-url-polyfill/auto';

// ── PARCHE DE SEGURIDAD: WHATWG-FETCH STATUS 0 BUG ──
// Corrige el crash "Failed to construct 'Response': The status provided (0) is outside the range [200, 599]"
(function patchResponseAndFetch() {
  if (typeof global === 'undefined') return;

  // 1. Parche al constructor de Response
  const wrapResponse = (Original) => {
    if (!Original || Original.__isPatched) return Original;
    const Patched = function (body, init) {
      if (init && init.status === 0) {
        init = { ...init, status: 500 };
      }
      return new Original(body, init);
    };
    Patched.prototype = Original.prototype;
    Object.setPrototypeOf(Patched, Original);
    Patched.__isPatched = true;
    return Patched;
  };

  if (global.Response) {
    global.Response = wrapResponse(global.Response);
  } else {
    let currentResponse = undefined;
    Object.defineProperty(global, 'Response', {
      configurable: true,
      enumerable: true,
      get() { return currentResponse; },
      set(val) { currentResponse = wrapResponse(val); }
    });
  }

  // 2. Parche a fetch para capturar RangeErrors internos de Response en closures cerrados
  const wrapFetch = (Original) => {
    if (!Original || Original.__isPatched) return Original;
    const Patched = function (input, init) {
      try {
        return Original(input, init).catch((error) => {
          if (error && error.message && error.message.includes("Failed to construct 'Response'")) {
            console.warn('[Fetch Patch] Intercepted Response status 0 crash, fallback to 500');
            return new global.Response(null, { status: 500, statusText: 'Network Error (Status 0)' });
          }
          throw error;
        });
      } catch (error) {
        if (error && error.message && error.message.includes("Failed to construct 'Response'")) {
          console.warn('[Fetch Patch] Intercepted sync Response status 0 crash, fallback to 500');
          return Promise.resolve(new global.Response(null, { status: 500, statusText: 'Network Error (Status 0)' }));
        }
        throw error;
      }
    };
    Patched.__isPatched = true;
    return Patched;
  };

  if (global.fetch) {
    global.fetch = wrapFetch(global.fetch);
  } else {
    let currentFetch = undefined;
    Object.defineProperty(global, 'fetch', {
      configurable: true,
      enumerable: true,
      get() { return currentFetch; },
      set(val) { currentFetch = wrapFetch(val); }
    });
  }
})();

import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import { configureAmplify } from './src/services/amplifyConfig';
import { registerBackgroundMessageHandler } from './src/services/pushNotificationService';

// Configuramos Amplify en el punto de entrada absoluto de la app
configureAmplify();

// ── Push Notifications ────────────────────────────────────────────────────────
// Registrar handlers ANTES de AppRegistry (requerido por Firebase)
registerBackgroundMessageHandler();

AppRegistry.registerComponent(appName, () => App);

