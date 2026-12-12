/**
 * @format
 */

// Polyfills — MUST be first, before aws-amplify
import 'react-native-get-random-values';
import 'react-native-gesture-handler';

// Amplify — configure after polyfills, before App render
import { Amplify } from 'aws-amplify';

import {
  AMPLIFY_AUTH_USER_POOL_ID,
  AMPLIFY_AUTH_USER_POOL_CLIENT_ID,
  AMPLIFY_AUTH_IDENTITY_POOL_ID,
  AMPLIFY_DATA_URL,
  AMPLIFY_DATA_API_KEY,
  AWS_S3_BUCKET,
  AWS_S3_REGION,
} from '@env';

Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId: AMPLIFY_AUTH_USER_POOL_ID,
      userPoolClientId: AMPLIFY_AUTH_USER_POOL_CLIENT_ID,
      identityPoolId: AMPLIFY_AUTH_IDENTITY_POOL_ID,
      loginWith: {
        email: true,
        phone: true,
      },
      passwordless: {
        smsOtpEnabled: true,
        preferredChallenge: 'SMS_OTP',
      },
    },
  },
  API: {
    GraphQL: {
      endpoint: AMPLIFY_DATA_URL,
      region: 'us-east-1',
      defaultAuthMode: 'userPool',
      apiKey: AMPLIFY_DATA_API_KEY,
    },
  },
  Storage: {
    S3: {
      bucket: AWS_S3_BUCKET,
      region: AWS_S3_REGION,
    },
  },
});

import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
