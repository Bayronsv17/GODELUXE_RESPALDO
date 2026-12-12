/**
 * Configuración runtime de Amplify para goDeluxe.
 *
 * Mantiene auth/data fijos al backend legacy definido en .env.
 */

import {
  AMPLIFY_AUTH_USER_POOL_ID,
  AMPLIFY_AUTH_USER_POOL_CLIENT_ID,
  AMPLIFY_AUTH_IDENTITY_POOL_ID,
  AMPLIFY_DATA_URL,
  AMPLIFY_DATA_API_KEY,
} from '@env';

export const buildAmplifyRuntimeOutputs = (outputs) => {
  if (!AMPLIFY_AUTH_USER_POOL_ID || !AMPLIFY_AUTH_USER_POOL_CLIENT_ID) {
    throw new Error('[Amplify] .env debe definir AMPLIFY_AUTH_USER_POOL_ID y AMPLIFY_AUTH_USER_POOL_CLIENT_ID');
  }

  if (!AMPLIFY_DATA_URL || !AMPLIFY_DATA_API_KEY) {
    throw new Error('[Amplify] .env debe definir AMPLIFY_DATA_URL y AMPLIFY_DATA_API_KEY');
  }

  return {
    Auth: {
      Cognito: {
        userPoolId: AMPLIFY_AUTH_USER_POOL_ID,
        userPoolClientId: AMPLIFY_AUTH_USER_POOL_CLIENT_ID,
        identityPoolId: AMPLIFY_AUTH_IDENTITY_POOL_ID,
        loginWith: { email: true, phone: true },
        passwordless: {
          smsOtpEnabled: true,
          preferredChallenge: 'SMS_OTP',
        },
        signUpVerificationMethod: 'code',
        userAttributes: { email: { required: true } },
        passwordPolicy: {
          minLength: 8,
          requireLowercase: true,
          requireNumbers: true,
          requireSymbols: true,
          requireUppercase: true,
        },
      },
    },
    API: {
      GraphQL: {
        endpoint: AMPLIFY_DATA_URL,
        region: 'us-east-1',
        defaultAuthMode: 'userPool',
        apiKey: AMPLIFY_DATA_API_KEY, // se mantiene para service-to-service (Lambdas)
      },
    },
    data: outputs?.data,
  };
};

export default buildAmplifyRuntimeOutputs;
