jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

require('react-native-gesture-handler/jestSetup');

jest.mock('aws-amplify', () => ({
  Amplify: {
    configure: jest.fn(),
  },
}));

const mockGraphqlClient = {
  graphql: jest.fn(() => ({
    subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })),
  })),
};

jest.mock('aws-amplify/api', () => ({
  generateClient: jest.fn(() => mockGraphqlClient),
}));

jest.mock('aws-amplify/auth', () => ({
  autoSignIn: jest.fn(),
  confirmSignIn: jest.fn(),
  confirmResetPassword: jest.fn(),
  fetchAuthSession: jest.fn(async () => ({})),
  getCurrentUser: jest.fn(),
  resetPassword: jest.fn(),
  signIn: jest.fn(),
  signOut: jest.fn(async () => undefined),
  signUp: jest.fn(),
  confirmSignUp: jest.fn(),
  resendSignUpCode: jest.fn(),
  deleteUser: jest.fn(),
}));

jest.mock('aws-amplify/auth/cognito', () => ({
  cognitoUserPoolsTokenProvider: {
    getTokens: jest.fn(async () => null),
    tokenOrchestrator: {
      setTokens: jest.fn(),
    },
  },
}));

jest.mock('aws-amplify/storage', () => ({
  downloadData: jest.fn(() => ({ result: Promise.resolve({ body: { blob: async () => new Blob() } }) })),
  getUrl: jest.fn(),
  uploadData: jest.fn(() => ({ result: Promise.resolve({}) })),
}));

jest.mock('react-native-compressor', () => ({
  Image: {
    compress: jest.fn(async () => ''),
  },
}));

jest.mock('@react-native-community/netinfo', () => ({
  addEventListener: jest.fn(() => jest.fn()),
  fetch: jest.fn(async () => ({
    isConnected: true,
    isInternetReachable: true,
  })),
}));

jest.mock('@react-native-community/geolocation', () => ({
  setRNConfiguration: jest.fn(),
  watchPosition: jest.fn(() => 1),
  clearWatch: jest.fn(),
  getCurrentPosition: jest.fn(),
}));

jest.mock('react-native-maps', () => {
  const React = require('react');
  const { View } = require('react-native');
  const MockMapView = React.forwardRef((props, ref) => <View ref={ref} {...props} />);
  return {
    __esModule: true,
    default: MockMapView,
    Marker: (props) => <View {...props} />,
    Polygon: (props) => <View {...props} />,
    Polyline: (props) => <View {...props} />,
    Circle: (props) => <View {...props} />,
    PROVIDER_GOOGLE: 'google',
  };
});

jest.mock('react-native-maps-directions', () => {
  const React = require('react');
  const { View } = require('react-native');
  return (props) => <View {...props} />;
});

jest.mock('react-native-image-picker', () => ({
  launchImageLibrary: jest.fn(async () => ({ didCancel: true })),
  launchCamera: jest.fn(async () => ({ didCancel: true })),
}));

// Connect embedded onboarding is a native Stripe surface in production. Keep
// unit tests focused on wallet orchestration without loading the native bridge.
jest.mock('@stripe/stripe-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    ConnectComponentsProvider: ({ children, ...props }) => <View {...props}>{children}</View>,
    ConnectAccountOnboarding: ({ onExit, onLoadError, ...props }) => (
      <View testID="mock-connect-account-onboarding" {...props} onExit={onExit} onLoadError={onLoadError} />
    ),
    loadConnectAndInitialize: jest.fn(options => options),
    initStripe: jest.fn(async () => undefined),
    handleURLCallback: jest.fn(async () => true),
    initPaymentSheet: jest.fn(async () => ({})),
    presentPaymentSheet: jest.fn(async () => ({})),
    retrieveSetupIntent: jest.fn(async () => ({
      setupIntent: { id: 'seti_test_backup', status: 'Succeeded' },
    })),
    LinkDisplay: { AUTOMATIC: 'automatic', NEVER: 'never' },
  };
});
