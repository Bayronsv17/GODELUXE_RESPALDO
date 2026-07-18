module.exports = {
  preset: 'react-native',
  setupFiles: ['<rootDir>/jest.setup.js'],
  // Lambda helpers use Node's built-in test runner and are validated
  // separately with `node --test`.
  testPathIgnorePatterns: ['<rootDir>/backend-lambdas/'],
  moduleNameMapper: {
    '^react-native-get-random-values$': '<rootDir>/__mocks__/react-native-get-random-values.js',
    '^react-native-url-polyfill/auto$': '<rootDir>/__mocks__/react-native-url-polyfill-auto.js',
    '^react-native-vector-icons/(.*)$': '<rootDir>/__mocks__/react-native-vector-icons.js',
    '^react-native-webview$': '<rootDir>/__mocks__/react-native-webview.js',
  },
};
