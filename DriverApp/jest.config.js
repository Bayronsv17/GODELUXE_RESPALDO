module.exports = {
  preset: 'react-native',
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?)/|react-native-reanimated/|react-native-worklets/|react-native-gesture-handler/)'],
  setupFiles: ['<rootDir>/jest.setup.js'],
  // Lambda helpers use Node's built-in test runner and are validated
  // separately with `node --test`.
  // Backend contract tests use Node's built-in test runner (`node --test`)
  // and are executed through `npm run test:backend`, not Jest/RN.
  testPathIgnorePatterns: ['<rootDir>/backend/', '<rootDir>/backend-lambdas/'],
  moduleNameMapper: {
    '^react-native-get-random-values$': '<rootDir>/__mocks__/react-native-get-random-values.js',
    '^react-native-url-polyfill/auto$': '<rootDir>/__mocks__/react-native-url-polyfill-auto.js',
    '^react-native-vector-icons/(.*)$': '<rootDir>/__mocks__/react-native-vector-icons.js',
  },
};
