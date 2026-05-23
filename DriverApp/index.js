/**
 * @format
 */

import 'react-native-get-random-values';
import 'react-native-url-polyfill/auto';
import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import { configureAmplify } from './src/services/amplifyConfig';

// Configuramos Amplify en el punto de entrada absoluto de la app
configureAmplify();

AppRegistry.registerComponent(appName, () => App);
