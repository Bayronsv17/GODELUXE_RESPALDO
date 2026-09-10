jest.mock('../env', () => ({
  config: {
    AMPLIFY: {
      DATA_URL: 'https://driver.example.test/graphql',
      PROJECT_REGION: 'us-east-1',
      AUTH_IDENTITY_POOL_ID: 'us-east-1:identity',
      AUTH_USER_POOL_ID: 'us-east-1_pool',
      AUTH_USER_POOL_CLIENT_ID: 'client-id',
      AWS_S3_BUCKET: 'driver-bucket',
      AWS_S3_BUCKET_REGION: 'us-east-1',
    },
  },
}));

import { amplifyRuntimeConfig } from '../amplifyRuntimeConfig';

describe('amplifyRuntimeConfig', () => {
  it('uses userPool as the only GraphQL auth mode and omits apiKey', () => {
    expect(amplifyRuntimeConfig.API?.GraphQL).toMatchObject({
      endpoint: 'https://driver.example.test/graphql',
      region: 'us-east-1',
      defaultAuthMode: 'userPool',
    });
    expect(amplifyRuntimeConfig.API?.GraphQL).not.toHaveProperty('apiKey');
    expect(amplifyRuntimeConfig.Auth?.Cognito).toMatchObject({
      identityPoolId: 'us-east-1:identity',
      userPoolId: 'us-east-1_pool',
      userPoolClientId: 'client-id',
    });
  });
});
