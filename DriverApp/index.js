/**
 * @format
 *
 * IMPORTANTE: Los handlers de Firebase y Notifee en background/killed deben
 * registrarse ANTES de AppRegistry.registerComponent().
 * Ver: https://rnfirebase.io/messaging/usage#background--quit-state-messages
 */

import 'react-native-get-random-values';
import 'react-native-url-polyfill/auto';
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

