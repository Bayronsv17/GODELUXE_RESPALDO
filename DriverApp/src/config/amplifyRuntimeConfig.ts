import type { ResourcesConfig } from 'aws-amplify';
import { config } from './env';

const graphQlAuthMode = (() => {
  switch (config.AMPLIFY.APPSYNC_AUTH_TYPE) {
    case 'AMAZON_COGNITO_USER_POOLS':
      return 'userPool' as const;
    case 'AWS_IAM':
      return 'iam' as const;
    case 'OPENID_CONNECT':
      return 'oidc' as const;
    case 'AWS_LAMBDA':
      return 'lambda' as const;
    case 'API_KEY':
    default:
      return 'apiKey' as const;
  }
})();

/**
 * Runtime configuration for the Driver App only.
 *
 * This deliberately uses Amplify's current resource-config shape. The legacy
 * aws-exports shape cannot describe Cognito passwordless SMS OTP, causing the
 * client SDK to incorrectly require a password during sign-up.
 */
export const amplifyRuntimeConfig: ResourcesConfig = {
  API: {
    GraphQL: {
      endpoint: config.AMPLIFY.APPSYNC_GRAPHQL_ENDPOINT,
      region: config.AMPLIFY.APPSYNC_REGION,
      defaultAuthMode: graphQlAuthMode,
      ...(config.AMPLIFY.APPSYNC_API_KEY ? { apiKey: config.AMPLIFY.APPSYNC_API_KEY } : {}),
    },
  },
  Auth: {
    Cognito: {
      identityPoolId: config.AMPLIFY.COGNITO_IDENTITY_POOL_ID,
      userPoolId: config.AMPLIFY.USER_POOL_ID,
      userPoolClientId: config.AMPLIFY.USER_POOL_WEB_CLIENT_ID,
      loginWith: { phone: true },
      userAttributes: {
        phone_number: { required: true },
      },
      mfa: { status: 'off' },
      passwordless: {
        smsOtpEnabled: true,
        preferredChallenge: 'SMS_OTP',
      },
    },
  },
  Storage: {
    S3: {
      bucket: config.AMPLIFY.S3_BUCKET,
      region: config.AMPLIFY.S3_BUCKET_REGION,
    },
  },
};

export default amplifyRuntimeConfig;
