/**
 * @format
 */

// Polyfills — MUST be first, before aws-amplify
import 'react-native-get-random-values';
import 'react-native-gesture-handler';

// Amplify Gen 2 — configure after polyfills, before App render
import { Amplify } from 'aws-amplify';
import amplifyOutputs from './amplify_outputs.json';
Amplify.configure(amplifyOutputs);

import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
