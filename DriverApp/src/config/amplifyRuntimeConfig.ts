import type { ResourcesConfig } from 'aws-amplify';
import { config } from './env';

/**
 * Runtime configuration for the Driver App.
 *
 * The mobile client uses Cognito user pools as the only GraphQL auth mode.
 * API-key access is intentionally kept out of the APK and out of this runtime
 * configuration so the app cannot fall back to an insecure GraphQL path.
 */
export const amplifyRuntimeConfig: ResourcesConfig = {
  API: {
    GraphQL: {
      endpoint: config.AMPLIFY.DATA_URL,
      region: config.AMPLIFY.PROJECT_REGION,
      defaultAuthMode: 'userPool',
    },
  },
  Auth: {
    Cognito: {
      identityPoolId: config.AMPLIFY.AUTH_IDENTITY_POOL_ID,
      userPoolId: config.AMPLIFY.AUTH_USER_POOL_ID,
      userPoolClientId: config.AMPLIFY.AUTH_USER_POOL_CLIENT_ID,
      loginWith: { email: true },
      userAttributes: {
        email: { required: true },
      },
      mfa: { status: 'off' },
    },
  },
  Storage: {
    S3: {
      bucket: config.AMPLIFY.AWS_S3_BUCKET,
      region: config.AMPLIFY.AWS_S3_BUCKET_REGION,
    },
  },
};

export default amplifyRuntimeConfig;
