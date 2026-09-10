jest.mock('aws-amplify', () => ({
  Amplify: {
    configure: jest.fn(),
  },
}));

jest.mock('aws-amplify/api', () => ({
  generateClient: jest.fn(() => ({ graphql: jest.fn() })),
}));

jest.mock('../amplifyRuntimeConfig', () => ({
  __esModule: true,
  default: {
    API: {
      GraphQL: {
        endpoint: 'https://driver.example.test/graphql',
        region: 'us-east-1',
        defaultAuthMode: 'userPool',
      },
    },
  },
}));

import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/api';
import { authClient, configureAmplify } from '../../services/amplifyConfig';

describe('amplifyConfig', () => {
  it('configures Amplify once and creates one userPool client', () => {
    expect(Amplify.configure).toHaveBeenCalledTimes(1);
    expect(generateClient).toHaveBeenNthCalledWith(1, { authMode: 'userPool' });
    expect(generateClient).toHaveBeenCalledTimes(1);
    expect(authClient).toBeDefined();

    configureAmplify();
    expect(Amplify.configure).toHaveBeenCalledTimes(1);
  });
});
